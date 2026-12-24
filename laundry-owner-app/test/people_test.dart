import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/session/store_scope.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/customers/customer_screen.dart';
import 'package:laundry_owner/features/customers/customers_screen.dart';
import 'package:laundry_owner/features/invoices/invoices_screen.dart';
import 'package:laundry_owner/features/partners/partners_screen.dart';
import 'package:laundry_owner/features/receiving/receiving_count.dart';
import 'package:laundry_owner/features/receiving/receiving_screen.dart';
import 'package:laundry_owner/features/receiving/receiving_sheet_screen.dart';
import 'package:laundry_owner/features/schedule_pickup/pickup_rules.dart';
import 'package:laundry_owner/features/schedule_pickup/schedule_pickup_screen.dart';
import 'package:laundry_owner/features/shared/date_range.dart';
import 'package:laundry_owner/features/shared/paged.dart';
import 'package:laundry_owner/features/team/staff_sheet.dart';
import 'package:laundry_owner/features/team/team_groups.dart';
import 'package:laundry_owner/features/team/team_screen.dart';

const _store = {'id': 'm', 'name': 'Main Store with a rather long name', 'code': 'MAIN', 'isActive': true, 'pickupEnabled': true};
const _loc = {'id': 'm', 'name': 'Main Store with a rather long name'};
const _rule = {'name': 'Festive season at the main store', 'scope': 'store', 'freeAbove': 399, 'minItemsFree': 10, 'deliveryCharge': 40, 'pickupCharge': 20, 'charge': 60};
const _customer = {
  'id': 'u', 'name': 'Venkataraman Subramanian Iyer', 'email': 'venkataraman.subramanian@example.com', 'phone': '9876543210', 'isActive': true, 'isVerified': true, //
  'created_at': '2026-11-23T18:43:58Z',
};
const _order = {
  'id': 'b', 'orderNumber': 'BLK-0004-LONG', 'invoiceNumber': 'INV-00003', 'status': 'picked_up', 'orderType': 'online', 'bookingType': 'bulk_pickup', //
  'customerName': 'Venkataraman Subramanian Iyer', 'customerPhone': '9867001122', 'pickupDate': '2026-12-26', 'locationId': 'm', 'location': _loc, 'verificationStatus': 'pending',
  'total': '12885.50', 'amountPaid': '885.50', 'paymentStatus': 'pending', 'paymentMethod': 'cod', 'driverId': null, 'notes': 'Hotel linen, please ring at the back door',
  'timeSlot': {'label': '08:00 AM - 10:00 AM', 'startTime': '08:00', 'endTime': '10:30'}, 'created_at': '2026-12-23T18:43:58Z',
};
const _slot = {
  'id': 's', 'label': 'Early morning for hotels', 'startTime': '08:00', 'endTime': '10:30', 'maxBookings': 20, 'days': [1, 2, 3, 4, 5, 6], 'allLocations': true, 'isActive': true, //
  'locations': [{'locationId': 'm', 'maxBookings': 0}], 'upcomingBookings': 3,
};

/// One answer per path: the longest that fits
final _answers = <String, Object>{
  '/admin/locations': [_store],
  '/admin/users': {'users': [_customer], 'total': 1, 'totalPages': 1},
  '/admin/users/u': {
    'user': _customer, 'stats': {'ordersCount': 12, 'totalSpent': 185000.5, 'reviewsCount': 3, 'walletBalance': 2500}, 'recentOrders': [_order], //
    'addresses': [{'id': 'a', 'label': 'Home', 'addressLine1': '12 Long Street Apartments', 'city': 'Mumbai', 'state': 'Maharashtra', 'pincode': '400058', 'isDefault': true}],
  },
  '/admin/receiving/search': [_order],
  '/admin/receiving/b': {
    'booking': _order,
    'items': [
      {'id': 'i1', 'name': 'Bedsheet (double, with pillow covers)', 'quantity': 3, 'expected': 3, 'receivedQuantity': null},
      {'id': 'i2', 'name': 'Towel', 'quantity': 6, 'expected': 6, 'receivedQuantity': null},
    ],
    'services': <Object>[], 'verifications': <Object>[],
  },
  '/admin/invoices': {
    'invoices': [
      {
        'id': 'v', 'invoiceNumber': 'INV-2026-000123-LONG', 'status': 'issued', 'issuedAt': '2026-12-23T18:55:46Z', 'total': 128650.5, 'taxTotal': 4050.5, 'bookingId': 'b', 'orderNumber': '0004', //
        'orderType': 'offline', 'customerName': 'Venkataraman Subramanian Iyer', 'customerPhone': '9833445566', 'locationId': 'm', 'orderLocationId': 'x', 'storeName': 'Main Store with a rather long name',
        'orderStoreName': 'Andheri West', 'state': 'partially_paid', 'balanceDue': 12000,
      },
      {'id': 'w', 'invoiceNumber': 'INV-00004', 'status': 'cancelled', 'issuedAt': '2026-12-23T18:55:46Z', 'total': 265.5, 'taxTotal': 40.5, 'state': 'cancelled', 'cancelReason': 'Name misspelt on the bill', 'replacedBy': 'INV-00006'},
      {'id': 'y', 'invoiceNumber': 'INV-00007', 'status': 'issued', 'issuedAt': '2026-12-23T18:55:46Z', 'total': 90, 'state': 'paid', 'orderNumber': '7', 'locationId': 'm', 'orderLocationId': 'm'},
    ],
    'total': 60, 'page': 1, 'totalPages': 3, 'counts': {'all': 60, 'paid': 40, 'due': 18, 'refunded': 2, 'cancelled': 1}, 'summary': {'invoiced': 1286500.5, 'gst': 140500.25, 'toCollect': 312000}, //
  },
  '/admin/delivery-boys': [
    {'id': 'd', 'name': 'Santhosh Kumar Venkatesan', 'email': 'santhosh.kumar.venkatesan@example.com', 'phone': '9845012312', 'isActive': true, 'locationId': 'm', 'location': _loc, 'activeOrders': 12, 'totalDelivered': 1204},
    {'id': 'e', 'name': 'Off', 'phone': '9845012313', 'isActive': false, 'activeOrders': 0, 'totalDelivered': 0},
  ],
  '/admin/staff': [
    {'id': 't', 'name': 'Kavitha Reddy', 'email': 'kavitha.reddy.manager@example.com', 'phone': '9845012399', 'role': 'manager', 'isActive': true, 'lastLoginAt': null, 'location': _loc},
  ],
  '/bookings': {'bookings': [_order, {..._order, 'id': 'c', 'status': 'confirmed', 'total': '0', 'amountPaid': '0', 'paymentMethod': 'online'}], 'total': 2, 'totalPages': 1},
  '/admin/pickup/summary': {'today': '2026-12-24', 'byStatus': {'picked_up': 1}, 'unassigned': 1, 'upcoming': <Object>[], 'enabled': true, 'bulkEnabled': true},
  '/admin/pickup/settings': {
    'enabled': true, 'bulkEnabled': true, 'minAdvanceDays': 1, 'maxAdvanceDays': 14, 'timezone': 'Asia/Kolkata', 'workingDays': [1, 2, 3, 4, 5, 6], 'instructions': 'Keep clothes packed.', 'policies': 'A', //
    'updated_at': 'x', 'today': '2026-12-24',
  },
  '/admin/pickup/slots': [_slot],
  '/admin/pickup/slot-overrides': [{'id': 'o', 'date': '2026-12-31', 'maxBookings': 0, 'reason': "New Year's Eve, closing early", 'timeSlot': {'label': '06:00 PM - 09:00 PM'}, 'location': null}],
  '/admin/pickup/date-exceptions': [{'id': 'x', 'date': '2027-01-01', 'locationId': null, 'isOpen': false, 'reason': 'New Year holiday', 'location': null}],
  '/admin/pickup/delivery-charges': {
    'rules': [{'id': 'r', ..._rule, 'locationId': 'm', 'location': _loc, 'effectiveFrom': '2026-12-24', 'effectiveTo': '2027-01-15', 'isActive': true}],
    'applying': [{'locationId': 'm', 'name': 'Main Store with a rather long name', 'rule': _rule}],
  },
  '/admin/pickup/locations': [{..._store, 'maxAdvanceDays': null, 'partners': 0, 'charges': _rule}],
  '/admin/pickup/audit-logs': {
    'logs': [
      {'id': 'l', 'action': 'slot.update', 'before': {'maxBookings': 20, 'days': [0, 1, 2, 3, 4, 5, 6]}, 'after': {'maxBookings': 15, 'days': [1, 2, 3, 4, 5]}, 'actor': {'name': 'Store Owner', 'role': 'admin'}, 'created_at': '2026-12-23T18:55:47Z'},
    ],
    'total': 1, 'totalPages': 1,
  },
};

class _FakeApi implements Api {
  final sent = <(String, Object?)>[];

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async =>
      _answers.containsKey(path) ? ApiResult(_answers[path], '') : throw ApiException('No answer for $path');

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    sent.add((path, body));
    return ApiResult(const <String, dynamic>{}, 'Saved');
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

class _Session extends SessionController {
  _Session(this.role);
  final String role;
  @override
  Session build() => Session(user: StoreUser({'id': 'me', 'name': 'Me', 'role': role, if (role != 'admin') 'location': _loc}));
}

class _Scope extends StoreScope {
  _Scope(this.id);
  final String? id;
  @override
  String? build() => id;
}

void main() {
  test('a count needs a reason for every difference', () {
    final s = CountSheet.of([
      {'id': 'a', 'name': 'Shirt', 'expected': 3},
      {'id': 'b', 'name': 'Towel', 'expected': 2, 'receivedQuantity': 2},
    ]);
    expect([s.expected, s.received, s.differences, s.problem], [5, 5, 0, null]);
    s.lines[0].received = 2;
    expect(s.problem, contains('2 instead of 3'));
    s.lines[0].reason = ' One kept back ';
    s.extra.add(CountLine(id: 'i', name: 'Sock', received: 1, extra: true));
    expect(s.problem, contains('Sock'));
    s.extra[0].reason = 'In the bag';
    expect([s.problem, s.differences, s.received], [null, 2, 5]);
    expect((s.payload['lines'] as List).first, {'bookingItemId': 'a', 'receivedQuantity': 2, 'condition': '', 'reason': 'One kept back', 'note': ''});
    expect((s.payload['extra'] as List).single['itemId'], 'i');
  });

  test('equal filters make one query; pages are joined', () {
    expect(pageQuery('/x', 'k', {'search': 'a & b', 'tab': '', 'limit': 25}), pageQuery('/x', 'k', {'search': 'a & b', 'limit': 25}));
    expect(appendRows([{'id': 1}, {'id': 2}], [{'id': 2}, {'id': 3}]).map((r) => r['id']), [1, 2, 3]);
    expect(const Paged(rows: [{}, {}], last: {'total': 5, 'totalPages': 3}, page: 1).left, 3);
    expect(const Paged(rows: [{}, {}], last: {'total': 5, 'totalPages': 3}, page: 3).left, 0);
  });

  test('date ranges by name', () {
    expect(rangeLabel((from: '2026-12-18', to: '2026-12-24'), today: '2026-12-24'), 'Last 7 days');
    expect(rangeLabel((from: '2026-12-24', to: '2027-01-07'), today: '2026-12-24', presets: comingPresets), 'Next 14 days');
    expect(rangeLabel((from: '2026-12-01', to: ''), today: '2026-12-24'), 'From 1 Dec 2026');
  });

  test('team by store, managers first', () {
    Map<String, dynamic> p(String name, String role, String store) => {'name': name, 'email': '$name@x.in', 'phone': '9845012312', 'role': role, 'location': {'id': store, 'name': store}};
    final staff = [p('Zoya', 'manager', 'a'), p('Bina', 'counter_staff', 'a'), p('Anil', 'counter_staff', 'a'), p('Old', 'manager', 'gone')];
    final groups = groupStaff(staff, [{'id': 'b', 'name': 'B'}, {'id': 'a', 'name': 'A'}], withEmpty: true);
    expect([for (final g in groups) '${g.store['name']}: ${g.staff.map((s) => s['name']).join(' ')}'], ['A: Zoya Anil Bina', 'B: ', 'gone: Old']);
    expect(filterStaff(staff, role: 'counter_staff', query: 'BINA'), hasLength(1));
    expect(filterStaff(staff, query: '98450'), hasLength(4));
    expect(filterStaff(staff, query: '98'), isEmpty);
    String? problem(String password, {bool isNew = true}) => staffProblem(name: 'Al', email: 'a@b.in', phone: '9845012312', password: password, isNew: isNew, storeOk: true);
    expect([problem(''), problem('short'), problem('long enough'), problem('', isNew: false)], [isNotNull, isNotNull, isNull, isNull]);
  });

  test('pickup calendar', () {
    final settings = {'today': '2026-12-24', 'minAdvanceDays': 2, 'workingDays': [1, 2, 3, 4, 5, 6]}; // the 24th is a Thursday
    final exceptions = <Map<String, dynamic>>[
      {'date': '2026-12-27', 'locationId': null, 'isOpen': true, 'reason': ''},
      {'date': '2026-12-28', 'locationId': null, 'isOpen': false, 'reason': 'Stocktaking'},
      {'date': '2026-12-28', 'locationId': 'm', 'isOpen': true, 'reason': ''},
    ];
    List<DayKind> kinds(String store) => [for (final d in pickupCalendar(settings: settings, exceptions: exceptions, store: store, windowDays: 4, count: 6)) d.kind];
    expect(kinds(''), [DayKind.today, DayKind.tooSoon, DayKind.open, DayKind.opened, DayKind.closed, DayKind.open]);
    expect(kinds('m')[4], DayKind.opened); // the store's own day wins
    expect(pickupCalendar(settings: settings, exceptions: const [], windowDays: 4, count: 11).map((d) => d.beyond).toList().indexOf(true), 5);
    expect(pickupCalendar(settings: settings, exceptions: const [], windowDays: 4, count: 4).last.kind, DayKind.weeklyOff); // Sunday
  });

  test('pickup words and money', () {
    expect([daysText([6, 1, 2, 3, 4, 5]), daysText([0, 3]), daysText([0, 1, 2, 3, 4, 5, 6])], ['Mon – Sat', 'Sun, Wed', 'Every day']);
    expect(autoSlotLabel('00:00', '12:30'), '12:00 AM - 12:30 PM');
    expect([chargeFor(_rule, 349, 12), chargeFor(_rule, 399, 12), chargeFor(_rule, 399, 9)], [60, 0, 60]);
    expect(chargeFor({..._rule, 'minItemsFree': null}, 399, 1), 0);
    expect(paymentPill(_order).$1, '₹12,000 due');
    expect(paymentPill({'paymentStatus': 'pending', 'paymentMethod': 'cod', 'total': '0'}).$1, 'Cash · billed after pickup');
    expect([canBill(_order), canBill({..._order, 'paymentStatus': 'paid'}), canAssign(_order)], [true, false, false]);
    expect(BillLine(itemId: 'i', name: 'Shirt', price: 40, quantity: 2).json, {'itemId': 'i', 'quantity': 2});
    expect(BillLine(name: 'Rug', price: 99.5).json, {'name': 'Rug', 'price': 99.5, 'quantity': 1});
  });

  test('activity in words', () {
    expect(activityChanges({'maxBookings': 20, 'updated_at': 'a', 'days': [0]}, {'maxBookings': 15, 'updated_at': 'b', 'days': [0]}), ['Max bookings: 20 → 15']);
    expect(activityChanges(null, {'date': '2027-01-01', 'locationId': 'm', 'isOpen': false, 'reason': ''}, stores: {'m': 'Main'}), ['Date: 1 Jan 2027', 'Store: Main', 'Is open: No']);
    expect(activityChanges({'name': 'Festive', 'id': 'x'}, null), ['Removed: Festive']);
  });

  // Small phone, large text: nothing may overflow (an overflow fails the test)
  Future<_FakeApi> show(WidgetTester tester, Widget screen, {String role = 'admin'}) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _FakeApi();
    await tester.pumpWidget(ProviderScope(
      retry: (_, _) => null,
      overrides: [
        apiProvider.overrideWithValue(api),
        sessionProvider.overrideWith(() => _Session(role)),
        storeScopeProvider.overrideWith(() => _Scope(role == 'admin' ? null : 'm')),
      ],
      child: MaterialApp(
        theme: AppTheme.light(useGoogleFonts: false),
        builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: const TextScaler.linear(1.3)), child: w!),
        home: screen,
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.textContaining('No answer for'), findsNothing);
    return api;
  }

  Future<void> scrollThrough(WidgetTester tester) async {
    for (var i = 0; i < 5; i++) {
      final lists = find.byType(Scrollable).evaluate().where((e) => (e.widget as Scrollable).axisDirection == AxisDirection.down && (e.renderObject! as RenderBox).size.height > 200);
      if (lists.isEmpty) return;
      await tester.dragFrom(const Offset(180, 600), const Offset(0, -450));
      await tester.pumpAndSettle();
    }
  }

  final screens = <String, Widget>{
    'customers': const CustomersScreen(),
    'customer': const CustomerScreen(id: 'u'),
    'receiving': const ReceivingScreen(),
    'receiving sheet': const ReceivingSheetScreen(id: 'b'),
    'invoices': const InvoicesScreen(),
    'partners': const PartnersScreen(),
    'team': const TeamScreen(),
  };
  for (final e in screens.entries) {
    testWidgets('${e.key} fits a small phone', (tester) async {
      await show(tester, e.value);
      await scrollThrough(tester);
    });
  }

  for (final role in ['admin', 'manager']) {
    testWidgets('every Schedule pickup tab fits a small phone ($role)', (tester) async {
      await show(tester, const SchedulePickupScreen(), role: role);
      expect(find.text('Activity'), role == 'admin' ? findsOneWidget : findsNothing);
      for (final tab in ['Bookings', 'Time slots', 'Dates', 'Charges', 'Stores', 'Settings', if (role == 'admin') 'Activity']) {
        final t = find.descendant(of: find.byType(TabBar), matching: find.text(tab));
        await tester.ensureVisible(t);
        await tester.tap(t);
        await tester.pumpAndSettle();
        expect(find.textContaining('No answer for'), findsNothing, reason: tab);
        await scrollThrough(tester);
      }
    });
  }

  // Each opens a sheet from its screen; the text is something only the sheet shows
  final sheets = <String, (Widget, String?, Finder Function(), String)>{
    'staff': (const TeamScreen(), null, () => find.text('Add staff'), 'What they do *'),
    'partner': (const PartnersScreen(), null, () => find.text('Add partner'), 'Full name *'),
    'invoice filters': (const InvoicesScreen(), null, () => find.byTooltip('Filters'), 'Invoice date'),
    'pickup filters': (const SchedulePickupScreen(), null, () => find.byTooltip('Filters'), 'Any status'),
    'bill': (const SchedulePickupScreen(), null, () => find.text('Edit bill'), 'Save bill'),
    'assign': (const SchedulePickupScreen(), null, () => find.text('Assign partner'), 'Pickup partner'),
    'slot': (const SchedulePickupScreen(), 'Time slots', () => find.text('Add time slot'), 'Store capacity (optional)'),
    'date capacity': (const SchedulePickupScreen(), 'Time slots', () => find.text('Set date capacity'), 'Capacity on a date'),
    'date': (const SchedulePickupScreen(), 'Dates', () => find.text('28'), 'Reason shown to customers'),
    'charge rule': (const SchedulePickupScreen(), 'Charges', () => find.text('Add charge rule'), 'Pickup charge'),
    'window': (const SchedulePickupScreen(), 'Stores', () => find.text('Booking window'), 'Customers can book up to (days ahead)'),
  };
  for (final MapEntry(:key, value: (screen, tab, button, shown)) in sheets.entries) {
    testWidgets('the $key sheet fits a small phone', (tester) async {
      await show(tester, screen);
      if (tab != null) {
        await tester.ensureVisible(find.text(tab));
        await tester.pumpAndSettle();
        await tester.tap(find.text(tab));
        await tester.pumpAndSettle();
      }
      final list = find.byType(Scrollable).evaluate().where((e) => (e.widget as Scrollable).axisDirection == AxisDirection.down).last;
      if (button().evaluate().isEmpty) await tester.scrollUntilVisible(button(), 200, scrollable: find.byWidget(list.widget));
      if (button().hitTestable().evaluate().isEmpty) await tester.ensureVisible(button().first);
      await tester.pumpAndSettle();
      await tester.tap(button().first);
      await tester.pumpAndSettle();
      expect(find.text(shown), findsWidgets);
      await scrollThrough(tester);
    });
  }

  testWidgets('a manager can re-issue but not only cancel an invoice', (tester) async {
    await show(tester, const InvoicesScreen(), role: 'manager');
    Future<void> menu(String invoice) async {
      await tester.scrollUntilVisible(find.byTooltip('More for $invoice'), 200, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(find.byTooltip('More for $invoice'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('More for $invoice'));
      await tester.pumpAndSettle();
    }

    await menu('INV-2026-000123-LONG'); // its order moved to another store
    expect(find.text('Call customer'), findsOneWidget);
    expect(find.textContaining('Open order'), findsNothing);
    expect(find.text('Cancel and re-issue'), findsNothing);
    await tester.tapAt(const Offset(5, 5));
    await tester.pumpAndSettle();
    await menu('INV-00007');
    expect(find.text('Cancel and re-issue'), findsOneWidget);
    expect(find.text('Cancel only'), findsNothing);
  });
}
