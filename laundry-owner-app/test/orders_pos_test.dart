import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/widgets/forms.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:laundry_owner/features/billing/garments_screen.dart';
import 'package:laundry_owner/features/home/home_screen.dart';
import 'package:laundry_owner/features/more/more_screen.dart';
import 'package:laundry_owner/features/orders/history_screen.dart';
import 'package:laundry_owner/features/orders/order_logic.dart';
import 'package:laundry_owner/features/orders/order_screen.dart';
import 'package:laundry_owner/features/orders/orders_screen.dart';
import 'package:laundry_owner/features/pos/bill_controller.dart';
import 'package:laundry_owner/features/pos/bill_math.dart';
import 'package:laundry_owner/features/pos/offline_bills.dart';
import 'package:laundry_owner/features/pos/pos_screen.dart';
import 'package:laundry_owner/features/reports/reports_screen.dart';
import 'package:laundry_owner/features/schedule_pickup/pickup_rules.dart';
import 'package:laundry_owner/features/shared/bill_sheet.dart';
import 'package:laundry_owner/features/shared/garment_picture.dart';
import 'package:shared_preferences/shared_preferences.dart';

final _tomorrow = addDays(istToday(), 1);
final _order = {
  'id': 'o1', 'orderNumber': 'ORD-20261224-0001', 'status': 'confirmed', 'orderType': 'online', 'bookingType': 'standard', 'customerName': 'Venkataraman Subramanian Iyer', //
  'customerPhone': '9820045610', 'locationId': 's1', 'total': '12345.50', 'subtotal': '12345.50', 'paymentStatus': 'pending', 'paymentMethod': 'cod', 'balanceDue': 12345.5, 'pickupDate': _tomorrow,
  'estimatedDeliveryDate': _tomorrow, 'verificationStatus': 'discrepancy', 'failedAttempts': 2, 'customerNote': 'Ring the bell twice please, the baby is sleeping', 'createdAt': '2026-12-23T10:00:00Z',
  'services': [{'name': 'Wash & Iron', 'icon': 'washing'}],
  'address': {'fullName': 'Venkat', 'phone': '9820045610', 'addressLine': 'Flat 1203, Tower B, Sai Krupa Heights, Linking Road', 'city': 'Mumbai', 'state': 'Maharashtra', 'pincode': '400050'},
  'items': [{'id': 'i1', 'name': 'Embroidered silk saree with border', 'quantity': 3, 'price': '4115.17', 'lineTotal': '12345.50', 'serviceName': 'Dry Cleaning'}],
  'timeline': const [], 'location': {'id': 's1', 'name': 'Main Store'},
};
final _garments = [
  for (var n = 1; n < 4; n++)
    {'id': 'g$n', 'tagNumber': 'NCL-MAIN-1048-00$n', 'name': 'Embroidered silk saree', 'serviceId': 'v1', 'serviceName': 'Dry Cleaning', 'price': '1200.00', 'lineTotal': '1200.00', 'status': n == 1 ? 'quality_check' : 'received', 'color': 'Red', 'tagPrintCount': n},
];

class _FakeApi implements Api {
  final more = <Map<String, dynamic>>[]; // items
  List<Map<String, dynamic>> categories = [{'id': 'c1', 'name': 'Garment'}];
  final sent = <(String, Map<String, dynamic>)>[];
  int failOrders = 0; // how many create-order requests get no answer

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async => ApiResult(switch (path) {
        '/admin/locations' => [{'id': 's1', 'name': 'Main Store', 'isActive': true}, {'id': 's2', 'name': 'Bandra', 'isActive': true}],
        '/bookings' => {'bookings': [_order, {..._order, 'id': 'o2', 'status': 'delivered', 'deliveredAt': '2026-12-23T10:00:00Z', 'paymentStatus': 'paid'}], 'total': 2, 'totalPages': 1},
        '/bookings/o1' => _order,
        '/admin/bookings/status-counts' => {'counts': {'confirmed': 1234, 'in_process': 5}, 'total': 1239},
        '/admin/bookings/summary' => {'today': {'total': 1204, 'online': 1200, 'offline': 4}, 'yesterday': {'total': 2}, 'inProcess': 5, 'ready': 2, 'completedToday': 3},
        '/admin/dashboard' => {'users': 1200, 'drivers': 4, 'orders': 99999, 'revenue': 12345678, 'week': [for (var d = 0; d < 7; d++) {'date': '2026-12-1$d', 'label': 'Mon', 'online': d, 'offline': 2}]},
        '/admin/pos/stats' => {'todayOfflineOrders': 4, 'offlineRevenue': 123456, 'pendingPayments': 3, 'paymentBreakdown': {'cash': 1, 'upi': 2, 'card': 3}},
        '/admin/bookings/o1/garments' => {
            'booking': {..._order, 'discount': '0.00', 'pricingStatus': null, 'verificationStatus': 'verified'},
            'payment': {'total': 3600, 'amountPaid': 100, 'balanceDue': 3500, 'creditDue': 200, 'paymentState': 'partially_paid'},
            'garments': _garments, 'services': [{'id': 'v1', 'name': 'Dry Cleaning'}], 'unexpanded': [{'name': 'Shirt', 'missing': 2}], //
            'preview': {'subtotal': 3600, 'itemDiscounts': 100, 'extras': 20, 'deliveryFee': 40, 'gst': 648, 'roundOff': 0.4, 'total': 4248}, 'invoiceBlocker': 'Finalize the price first',
          },
        '/admin/bookings/o1/invoice' => {'invoice': {'id': 'v1', 'invoiceNumber': 'INV-MAIN-2026-000123', 'status': 'issued', 'revision': 2, 'total': 4248, 'payment': {'amountPaid': 100, 'balanceDue': 4148}, 'revisions': const [], 'payments': [{'id': 'p', 'kind': 'payment', 'method': 'cash', 'source': 'counter', 'amount': 100, 'at': '2026-12-23T10:00:00Z'}]}},
        '/admin/pos/config' => {'gst': {'enabled': true, 'rate': 18, 'type': 'exclusive'}, 'roundOff': true, 'services': [
            {'id': 'v1', 'name': 'Wash & Iron', 'icon': 'washing', 'isDefault': true, 'prices': const {}},
            {'id': 'v2', 'name': 'Dry Cleaning', 'icon': 'dry_clean', 'prices': {'i1': {'price': 90, 'isAvailable': true}, 'i2': {'price': 1, 'isAvailable': false}}},
          ]},
        '/admin/reports' => {'groups': [{'key': 'g', 'title': 'Orders'}], 'reports': [for (var n = 0; n < 14; n++) {'key': 'r$n', 'group': 'g', 'title': 'Report $n', 'description': 'What was cleaned in the orders placed in the period: services, garments and more'}]},
        '/categories' => categories,
        '/categories/c1/items' => {'items': [{'id': 'i1', 'name': 'Shirt', 'price': '40.00'}, {'id': 'i2', 'name': 'Embroidered silk saree with border', 'price': '12500.00'}, {'id': 'i3', 'name': 'T-Shirt', 'price': '30.50', 'subCategoryId': 'm'}, ...more], 'total': 3},
        '/cart/favorites' => [{'itemId': 'i1'}],
        _ => const [],
      }, '');

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    sent.add((path, asMap(body)));
    if (path == '/admin/pos/drafts') return ApiResult({'draft': {'id': 'd1', 'orderNumber': '0012', 'holder': 'h'}}, '');
    if (path == '/admin/pos/create-order') {
      if (failOrders-- > 0) throw ApiException('no answer');
      return ApiResult({'booking': {..._order, 'orderNumber': '0012', 'paymentMethodDetail': 'Cash'}, 'invoiceId': 'v', 'garments': [{'id': 'g'}]}, 'Order created');
    }
    return ApiResult(const {}, '');
  }

  @override
  Future<ApiResult> put(String path, [Object? body, String? storeId]) async => ApiResult(const {}, '');
  @override
  Future<ApiResult> delete(String path, {Object? body, Map<String, dynamic>? query, String? storeId}) async => ApiResult(const {}, '');
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

Future<ProviderContainer> _container(_FakeApi api, {String role = 'admin', String? store = 's1'}) async {
  SharedPreferences.setMockInitialValues({
    'owner_user': jsonEncode({'id': 'u', 'name': 'Asha', 'email': 'a@b.c', 'role': role, if (role != 'admin') 'location': {'id': 's1', 'name': 'Main Store'}}),
    'owner_store_id': ?store,
  });
  final prefs = await SharedPreferences.getInstance();
  final c = ProviderContainer(retry: (_, _) => null, overrides: [prefsProvider.overrideWithValue(prefs), apiProvider.overrideWithValue(api)]);
  addTearDown(c.dispose);
  return c;
}

Future<void> _show(WidgetTester t, ProviderContainer c, Widget screen) async {
  t.view.physicalSize = const Size(360, 740);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(UncontrolledProviderScope(
    container: c,
    child: MaterialApp(
      theme: AppTheme.light(useGoogleFonts: false),
      builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: const TextScaler.linear(1.3)), child: child!),
      home: screen,
    ),
  ));
  for (var i = 0; i < 6; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

/// Leave the screen and stop the timers of the providers
Future<void> _close(WidgetTester t) async {
  final c = t.widget<UncontrolledProviderScope>(find.byType(UncontrolledProviderScope)).container;
  await t.pumpWidget(const SizedBox());
  c.dispose();
  await t.pump(const Duration(seconds: 5));
}

/// Scroll to the end, so that everything is laid out
Future<void> _toEnd(WidgetTester t) async {
  final list = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).first;
  for (var i = 0; i < 10; i++) {
    await t.drag(list, const Offset(0, -500), warnIfMissed: false);
    await t.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  test('totals and tag numbers are those of the dashboard', () {
    // Made with the dashboard's own billMath.js
    for (final c in (jsonDecode(File('test/bill_cases.json').readAsStringSync()) as List).map(asMap)) {
      final b = Bill(
        garments: [for (final g in asList(c['garments'])) Garment(name: 'x', price: toNum(g['price']), discount: toNum(g['discount']), printedSeq: g['printedSeq'] as int?)],
        percent: asMap(c['discount'])['type'] == 'percent',
        discount: str(asMap(c['discount'])['value']),
        printed: {for (final n in c['printedTags'] as List) n as int},
      );
      final t = billTotals(b, asMap(c['config']));
      expect({'subtotal': t.subtotal, 'discount': t.discount, 'tax': t.tax, 'roundOff': t.roundOff, 'total': t.total}, c['want']);
      expect(sequencesOf(b.garments, b.printed), c['seqs']);
    }
  });

  test('prices per service, search and pictures', () {
    final item = {'id': 'i', 'name': 'Shirt', 'price': '40'};
    expect(priceFor(item, {'prices': {'i': {'price': '90', 'isAvailable': true}}}), 90);
    expect(priceFor(item, {'prices': {'i': {'price': '90', 'isAvailable': false}}}), isNull);
    expect(priceFor(item, {'prices': const {}}), 40);
    // Priced by service only: never 0
    final own = {...item, 'price': '0.00', 'servicePricesOnly': true};
    expect((priceFor(own, {'prices': const {}}), priceNotSet(own, {'prices': const {}})), (null, true));
    expect((priceFor(own, {'prices': {'i': {'price': 0, 'isAvailable': false, 'notSet': true}}}), priceNotSet(own, {'prices': {'i': {'price': 0, 'isAvailable': false, 'notSet': true}}})), (null, true));
    expect((priceFor(own, {'prices': {'i': {'price': 0, 'isAvailable': false}}}), priceNotSet(own, {'prices': {'i': {'price': 0, 'isAvailable': false}}})), (null, false));
    expect((priceFor(own, {'prices': {'i': {'price': 4, 'isAvailable': true}}}), priceNotSet(own, {'prices': {'i': {'price': 4, 'isAvailable': true}}})), (4.0, false));
    expect(findItems([{'name': 'T-Shirt'}, {'name': 'Shirt'}, {'name': 'Bed'}], 'shirt').map((i) => i['name']), ['Shirt', 'T-Shirt']);
    expect([garmentPictureFor('T-Shirt'), garmentPictureFor('Pillow cover'), garmentPictureFor('Bedsheet')], ['tshirt', null, 'bedsheet']);
  });

  test('what stops a bill', () {
    const g = Garment(name: 'Shirt', price: 40, serviceId: 'v1');
    String? p(Bill b) => billProblem(b, billTotals(b, const {}), [{'id': 'v1'}], '2026-12-24')?.field;
    const ok = Bill(garments: [g], name: 'A', phone: '9820045610', ready: ('2026-12-24', ''));
    expect(p(ok), isNull);
    expect(p(const Bill()), 'garments');
    expect(p(ok.copyWith(phone: '982')), 'customer');
    expect(p(ok.copyWith(ready: () => ('2026-12-23', ''))), 'ready');
    expect(p(ok.copyWith(method: 'wallet', advance: '41')), 'advance');
    expect(p(ok.copyWith(percent: true, discount: '101')), 'discount');
    expect(p(ok.copyWith(garments: [g.copyWith(serviceId: 'gone')])), 'garments');
  });

  test('a lost answer never bills twice', () async {
    final api = _FakeApi()..failOrders = 1;
    final c = await _container(api);
    final bill = c.read(billProvider.notifier);
    bill.add('s1', const [Garment(itemId: 'i1', name: 'Shirt', price: 40)]);
    bill.edit((b) => b.copyWith(name: 'A', phone: '9820045610'));
    await Future<void>.delayed(Duration.zero);
    final two = await Future.wait([bill.save(const {}).then((_) => 'saved'), bill.save(const {}).then((_) => 'saved', onError: (_) => 'refused')]);
    expect(two, ['saved', 'refused']); // on the phone: test/offline_test.dart
    await Future<void>.delayed(const Duration(milliseconds: 20));
    bill.sent(c.read(offlineBillsProvider).single);
    final orders = [for (final s in api.sent) if (s.$1.endsWith('create-order')) s.$2];
    expect(orders, hasLength(2));
    expect(orders[0]['idempotencyKey'], orders[1]['idempotencyKey']);
    expect(orders[1]['draftId'], 'd1');
    expect(c.read(billProvider).saved?['invoiceId'], 'v');
    expect(c.read(billProvider).isEmpty, isTrue);
  });

  test('a changed bill after a lost answer names the earlier try', () async {
    final api = _FakeApi()..failOrders = 2;
    final c = await _container(api);
    final bill = c.read(billProvider.notifier);
    bill.add('s1', const [Garment(name: 'Shirt', price: 40)]);
    await bill.save(const {});
    await Future<void>.delayed(const Duration(milliseconds: 20)); // sent again at once: no answer either
    await bill.reopen(c.read(offlineBillsProvider).single);
    bill.more(c.read(billProvider).garments.first);
    await bill.save(const {});
    final orders = [for (final s in api.sent) if (s.$1.endsWith('create-order')) s.$2];
    expect(orders[2]['idempotencyKey'], isNot(orders[0]['idempotencyKey']));
    expect(orders[2]['earlierKeys'], [orders[0]['idempotencyKey']]);
  });

  test('an app order goes accept, assign, out for pickup, picked up, receive', () {
    OrderAction? next(Map<String, dynamic> o, [String role = 'counter_staff']) => mainAction({'orderType': 'online', 'pickupStartedAt': null, ...o}, role);
    expect(next({'status': 'confirmed'})?.to, 'pickup_scheduled'); // one tap; the pickup boy can come later
    expect(next({'status': 'pending'})?.act, Act.assign); // says that the payment isn't done
    expect(next({'status': 'pickup_scheduled'})?.act, Act.assign);
    expect(next({'status': 'pickup_scheduled', 'driverId': 'd'})?.act, Act.startPickup);
    expect(next({'status': 'pickup_scheduled', 'driverId': 'd', 'pickupStartedAt': '2026-12-24T10:00:00Z'})?.to, 'picked_up');
    expect(mainAction({'orderType': 'online', 'status': 'pickup_scheduled', 'driverId': 'd'}, 'admin')?.to, 'picked_up'); // older server
    expect(next({'status': 'picked_up'})?.act, Act.receive);
    expect(next({'status': 'picked_up', 'verificationStatus': 'verified'})?.to, 'in_process');
    expect([for (final o in [<String, dynamic>{}, {'driverId': 'd'}, {'driverId': 'd', 'pickupStartedAt': 'x'}]) statusPill({'status': 'pickup_scheduled', ...o}).label],
        ['Order accepted', 'Pickup boy assigned', 'Out for pickup']);
  });

  test('tabs count store orders in In progress, never with the new ones', () {
    final n = stageCounts({
      'counts': {'pending': 1, 'confirmed': 5, 'pickup_scheduled': 3, 'picked_up': 1, 'in_process': 4, 'ready': 2, 'ready_for_pickup': 1, 'out_for_delivery': 1, 'delivered': 9},
      'stages': {'new': 4, 'accepted': 6}, // two store orders not started
    });
    expect([for (final s in Stage.values) n[s]], [4, 4, 6, 3, 1, null]);
    expect(stageCounts({'counts': {'pending': 1, 'confirmed': 2}})[Stage.fresh], 3); // older server
  });

  test('next step of an order follows the role', () {
    expect(mainAction({..._order, 'status': 'in_process', 'orderType': 'offline'}, 'workshop_staff')?.to, 'ready');
    expect(mainAction({..._order, 'status': 'delivered'}, 'admin'), isNull);
    expect(otherActions(_order, 'counter_staff').any((a) => a.act == Act.cancel), isFalse);
    expect(otherActions(_order, 'manager').any((a) => a.act == Act.cancel), isTrue);
  });

  for (final (name, screen) in <(String, Widget)>[
    ('home', const HomeScreen()),
    ('orders', const OrdersScreen()),
    ('history', const HistoryScreen(initial: {'status': 'all', 'payment': 'paid', 'date': '2026-12-23', 'type': 'online'})),
    ('order', const OrderScreen(id: 'o1')),
    ('garments', const GarmentsScreen(id: 'o1')),
    ('more', const MoreScreen()),
  ]) {
    for (final role in ['admin', 'manager', 'workshop_staff']) {
      testWidgets('$name fits a small phone ($role)', (t) async {
        await _show(t, await _container(_FakeApi(), role: role, store: null), screen);
        await _toEnd(t);
        expect(t.takeException(), isNull);
        await _close(t);
      });
    }
  }

  for (final (name, screen) in <(String, Widget)>[
    ('reports', const ReportsScreen()),
    ('more', const MoreScreen()),
    ('order', const OrderScreen(id: 'o1')),
    ('new bill', const PosScreen()),
    ('a sheet', Builder(builder: (c) => TextButton(onPressed: () => showAppSheet<void>(c, title: 'Sheet', builder: (_, _) => [for (var n = 0; n < 40; n++) Text('Line $n')]), child: const Text('go')))),
  ]) {
    testWidgets("$name never scrolls behind the phone's own buttons", (t) async {
      t.view.padding = t.view.viewPadding = const FakeViewPadding(top: 30, bottom: 48);
      await _show(t, await _container(_FakeApi()), screen);
      if (name == 'a sheet') {
        await t.tap(find.text('go'));
        await t.pump();
        await t.pump(const Duration(seconds: 1));
      }
      final lists = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).evaluate();
      expect(lists, isNotEmpty);
      for (final e in lists) {
        final box = e.renderObject! as RenderBox;
        expect(box.localToGlobal(Offset(0, box.size.height)).dy, lessThanOrEqualTo(740 - 48));
      }
      expect(t.takeException(), isNull);
      await _close(t);
    });
  }

  testWidgets('an item without a price yet: said so, never billed as 0; a pickup bill asks for its service', (t) async {
    final api = _FakeApi()..more.addAll([{'id': 'k', 'name': 'Kandura', 'price': '0.00', 'servicePricesOnly': true}]);
    final c = await _container(api);
    await _show(t, c, const PosScreen());
    await t.enterText(find.byType(TextField).first, 'Kandura');
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('Price not set'), findsOneWidget);
    await t.tap(find.text('Price not set'));
    await t.pump(const Duration(milliseconds: 500));
    expect(find.textContaining('is not set yet'), findsOneWidget);
    expect(c.read(billProvider).isEmpty, isTrue);
    expect(t.takeException(), isNull);
    await _close(t);

    final d = await _container(_FakeApi()..more.addAll([{'id': 'i2', 'name': 'Blanket', 'price': '0.00', 'servicePricesOnly': true}, {'id': 'i1', 'name': 'Kandura', 'price': '0.00', 'servicePricesOnly': true}]));
    await _show(t, d, Builder(builder: (x) => TextButton(onPressed: () => billPickup(x, {..._order, 'items': const [], 'paymentMethod': 'cod'}), child: const Text('go'))));
    Future<void> tap(Finder f) async {
      await t.tap(f);
      for (var i = 0; i < 8; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
    }

    await tap(find.text('go'));
    await tap(find.text('Item'));
    await tap(find.text('Kandura'));
    expect(find.text('Kandura: which service?'), findsOneWidget);
    expect(find.text('Wash & Iron'), findsNothing); // no price with it
    await tap(find.text('Dry Cleaning'));
    expect(find.textContaining('₹90 each · Dry Cleaning'), findsOneWidget);
    await tap(find.text('Item'));
    await tap(find.text('Blanket'));
    expect(find.textContaining('The price of Blanket is not set yet'), findsOneWidget);
    expect(BillLine(itemId: 'i', serviceId: 'v2', name: 'K', price: 90).json, {'itemId': 'i', 'serviceId': 'v2', 'quantity': 1});
    expect(t.takeException(), isNull);
    await _close(t);
  });

  testWidgets('categories with and without sub-categories, and a new store without any', (t) async {
    final api = _FakeApi()..categories = [{'id': 'c1', 'name': 'Garment', 'subCategories': [{'id': 'm', 'name': 'Man'}, {'id': 'w', 'name': 'Woman'}]}];
    await _show(t, await _container(api), const PosScreen());
    expect(find.text('Man'), findsNothing); // all categories
    await t.ensureVisible(find.text('Garment'));
    await t.pump();
    await t.tap(find.text('Garment'));
    await t.pump();
    expect((find.text('Shirt').evaluate().length, find.text('T-Shirt').evaluate().length, find.text('Woman').evaluate().length), (1, 1, 0)); // also items without one; an empty one isn't offered
    await t.ensureVisible(find.text('Man'));
    await t.pump();
    await t.tap(find.text('Man'));
    await t.pump();
    expect((find.text('Shirt').evaluate().length, find.text('T-Shirt').evaluate().length), (0, 1));
    expect(t.takeException(), isNull);
    await _close(t);

    await _show(t, await _container(_FakeApi()..categories = []), const PosScreen());
    expect(find.text('No items yet'), findsOneWidget);
    expect(t.takeException(), isNull);
    await _close(t);
  });

  testWidgets('a bill from the first tap to saved', (t) async {
    final api = _FakeApi();
    final c = await _container(api);
    await _show(t, c, const PosScreen());
    await t.tap(find.text('Shirt'));
    await t.tap(find.text('Shirt'));
    await t.pump();
    expect(find.text('2 garments'), findsOneWidget);
    await t.ensureVisible(find.text('Dry Cleaning'));
    await t.pump();
    await t.tap(find.text('Dry Cleaning'));
    await t.pump();
    expect(find.text('₹90'), findsOneWidget); // that service's price; the saree isn't offered
    expect(find.textContaining('Embroidered'), findsNothing);
    await t.tap(find.text('Review bill'));
    await t.pump(const Duration(milliseconds: 300));
    c.read(billProvider.notifier).edit((b) => b.copyWith(name: 'Venkataraman Subramanian', phone: '9820045610', method: 'wallet', advance: '10', discount: '5'));
    await t.pump();
    await _toEnd(t);
    expect(t.takeException(), isNull);
    await t.tap(find.text('Save bill'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(find.text('Bill saved'), findsOneWidget);
    final sent = api.sent.lastWhere((s) => s.$1.endsWith('create-order')).$2;
    expect([sent['paymentStatus'], sent['amountReceived'], sent['discount'], (sent['garments'] as List).length], ['pending', 10.0, 5.0, 2]);
    await _toEnd(t);
    expect(t.takeException(), isNull);
    await t.tap(find.text('Next bill'));
    await t.pump();
    expect(find.text('New bill'), findsOneWidget);
    await _close(t);
  });

  testWidgets('a pop-up of a tab covers the bottom bar and its + button', (t) async {
    late BuildContext tab;
    var newBill = 0, saved = 0;
    await _show(
      t,
      await _container(_FakeApi()),
      Scaffold(
        body: Navigator(onGenerateRoute: (_) => MaterialPageRoute<void>(builder: (c) {
              tab = c;
              return const SizedBox();
            })),
        floatingActionButtonLocation: FloatingActionButtonLocation.centerDocked,
        floatingActionButton: FloatingActionButton(onPressed: () => newBill++),
        bottomNavigationBar: const SizedBox(height: 66),
      ),
    );
    Future<void> settle() => t.pump(const Duration(milliseconds: 600));
    final open = <Future<Object?> Function()>[
      () => showSheetWidget<void>(tab, SheetFrame(title: 'x', footer: FilledButton(onPressed: () => saved++, child: const Text('Save it')), children: const [])),
      () => showAppSheet<void>(tab, title: 'x', builder: (_, _) => const [], footer: (_, _) => FilledButton(onPressed: () => saved++, child: const Text('Save it'))),
      () => showFormSheet(tab, title: 'x', action: 'Save it', fields: (_, _) => const [], problem: () {
            saved++;
            return 'no';
          }, onSave: () async => null),
    ];
    for (final (i, show) in open.indexed) {
      show();
      await t.pump();
      await settle();
      expect(find.byType(FloatingActionButton).hitTestable(), findsNothing);
      await t.tap(find.text('Save it')); // its middle is where the + button is
      await t.pump();
      expect((saved, newBill), (i + 1, 0));
      await t.tap(find.byTooltip('Close'));
      await t.pump();
      await settle();
    }
    expect(find.text('Save it'), findsNothing);
    await _close(t);
  });

  testWidgets('the owner chooses the store of a bill', (t) async {
    await _show(t, await _container(_FakeApi(), store: null), const PosScreen());
    await t.tap(find.text('Bandra'));
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('Shirt'), findsOneWidget);
    await _close(t);
  });
}
