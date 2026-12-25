import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:laundry_owner/features/orders/order_card.dart';
import 'package:laundry_owner/features/orders/order_logic.dart';
import 'package:laundry_owner/features/orders/order_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

final _today = istToday(), _later = addDays(_today, 2);
Order _order(String status, [Map<String, dynamic> more = const {}]) => {
      'id': 'o1', 'orderNumber': '0012', 'status': status, 'orderType': 'online', 'bookingType': 'standard', 'customerName': 'Asha Rao', 'customerPhone': '9820045610',
      'locationId': 's1', 'location': {'id': 's1', 'name': 'Main Store'}, 'total': '200.00', 'balanceDue': 200, 'paymentStatus': 'pending', 'paymentMethod': 'cod',
      'pickupDate': _later, 'timeSlot': {'startTime': '10:00:00', 'endTime': '12:00:00'}, 'estimatedDeliveryDate': _later, 'pickupStartedAt': null, 'driverId': 'd1', 'driver': {'name': 'Ravi'},
      'verificationStatus': 'verified', 'items': const [], 'services': const [], ...more,
    };

/// Keeps one order; a step changes it like the server does
class _Server implements Api {
  _Server(this.order);
  Order order;
  bool refuse = false;

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async => ApiResult(path == '/bookings/o1' ? order : const [], '');
  @override
  Future<ApiResult> patch(String path, [Object? body, String? storeId]) async {
    if (refuse) throw ApiException('Someone else changed this order');
    order = {...order, 'status': asMap(body)['status']};
    return ApiResult(const {}, '');
  }

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    if (path.endsWith('/start-pickup')) order = {...order, 'pickupStartedAt': '2026-12-25T10:00:00Z'};
    if (path.endsWith('/deliver')) order = {...order, 'status': 'delivered'};
    return ApiResult(const {}, '');
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

final _opened = <String>[];

Future<void> _show(WidgetTester t, _Server api, {String role = 'admin', bool page = false, Size size = const Size(360, 760), double scale = 1}) async {
  _opened.clear();
  t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/url_launcher'), (c) async {
    if (c.method == 'launch') _opened.add('${(c.arguments as Map)['url']}');
    return true;
  });
  SharedPreferences.setMockInitialValues({
    'owner_user': jsonEncode({'id': 'u', 'name': 'O', 'email': 'a@b.c', 'role': role, if (role != 'admin') 'location': {'id': 's1', 'name': 'Main Store'}}),
    'owner_store_id': 's1',
  });
  final prefs = await SharedPreferences.getInstance();
  t.view
    ..physicalSize = size
    ..devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(const SizedBox()); // forget the user of an earlier case
  await t.pumpWidget(ProviderScope(
    retry: (_, _) => null,
    overrides: [prefsProvider.overrideWithValue(prefs), apiProvider.overrideWithValue(api)],
    child: MaterialApp(
      theme: AppTheme.light(useGoogleFonts: false),
      builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: child!),
      home: page ? const OrderScreen(id: 'o1') : Scaffold(body: ListView(children: [OrderCard(api.order)])),
    ),
  ));
  await _wait(t);
}

Future<void> _wait(WidgetTester t) async {
  for (var i = 0; i < 8; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

/// What WhatsApp was opened with
String get _written => Uri.parse(_opened.single).queryParameters['text']!;
final _tell = find.text('Tell Asha on WhatsApp');

void main() {
  final date = formatDate(_later).replaceFirst(' ${_today.substring(0, 4)}', '');

  test('the message of every step', () {
    String m(String s, [Map<String, dynamic> more = const {}]) => customerMessage(_order(s, more), 'Main Store');
    const c = 'Hello Asha Rao, your clothes (NClean order #0012)';
    expect(m('confirmed'), 'Hello Asha Rao, we have received your NClean order #0012. Pickup: $date, 10 AM - 12 PM.');
    expect(m('pickup_scheduled'), 'Hello Asha Rao, your NClean order #0012 is accepted. Pickup: $date, 10 AM - 12 PM.');
    expect(m('pickup_scheduled', {'pickupStartedAt': 'x'}), 'Hello Asha Rao, our pickup partner is on the way to collect your clothes (NClean order #0012).');
    expect(m('picked_up'), 'Hello Asha Rao, we have collected your clothes (NClean order #0012). Expected by $date.');
    expect(m('in_process', {'dueTime': '18:30:00'}), '$c are being cleaned. Expected by $date, 6:30 PM.');
    expect(m('ready'), '$c are cleaned and ready. We will deliver them soon. Total: ₹200.');
    expect(m('ready', {'orderType': 'offline'}), '$c are ready to collect at Main Store. Total: ₹200.');
    expect(m('ready_for_pickup', {'balanceDue': 120}), '$c are ready to collect at Main Store. Total: ₹200, to pay: ₹120.');
    expect(m('out_for_delivery', {'paymentStatus': 'paid'}), '$c are on the way to you. Total: ₹200 (paid).');
    expect(m('delivered'), '$c are delivered. Thank you!');
    expect(m('collected'), '$c are handed over. Thank you!');
    // Nothing false: no past dates, no price of a pickup not counted yet
    expect(m('in_process', {'estimatedDeliveryDate': addDays(_today, -1)}), '$c are being cleaned.');
    expect(m('ready', {'bookingType': 'bulk_pickup', 'total': '0'}), '$c are cleaned and ready. We will deliver them soon.');
    expect(m('cancelled'), 'Hello Asha Rao, this is NClean about your order #0012.');
    expect(whatsappLink(_order('ready', {'customerPhone': '12345'}), ''), '');
    expect(whatsappLink(_order('ready'), ''), startsWith('https://wa.me/919820045610?text=Hello%20Asha%20Rao%2C'));
  });

  // (the order before, the button pressed, what the customer reads)
  final steps = <(Order, String, String)>[
    (_order('confirmed'), 'Accept order', 'is accepted'),
    (_order('pickup_scheduled'), 'Out for pickup', 'on the way to collect'),
    (_order('pickup_scheduled', {'pickupStartedAt': 'x'}), 'Mark picked up', 'we have collected'),
    (_order('confirmed', {'orderType': 'offline'}), 'Start cleaning', 'are being cleaned'),
    (_order('in_process'), 'Mark ready', 'are cleaned and ready'),
    (_order('in_process', {'orderType': 'offline'}), 'Mark ready', 'ready to collect at Main Store'),
    (_order('ready'), 'Send for delivery', 'on the way to you'),
  ];
  for (final (order, button, text) in steps) {
    testWidgets('$button (${order['orderType']}): the button opens WhatsApp at the customer', (t) async {
      final api = _Server(order);
      await _show(t, api);
      await t.tap(find.text(button).last);
      await _wait(t);
      expect(_opened, isEmpty); // never by itself
      await t.tap(_tell);
      await _wait(t);
      expect(_opened.single, startsWith('https://wa.me/919820045610?'));
      expect(_written, contains(text));
      expect(_written, contains('#0012'));
    });
  }

  testWidgets('delivered through its form: offered too, on the order page', (t) async {
    await _show(t, _Server(_order('out_for_delivery')), page: true, size: const Size(360, 1400));
    await t.tap(find.text('Mark delivered'));
    await _wait(t);
    await t.tap(find.text('Confirm delivered').last);
    await _wait(t);
    await t.tap(_tell);
    await _wait(t);
    expect(_written, endsWith('are delivered. Thank you!'));
  });

  testWidgets('the icon on a card: today\'s status, without changing anything', (t) async {
    await _show(t, _Server(_order('in_process')));
    await t.tap(find.byTooltip('Message the customer on WhatsApp'));
    await _wait(t);
    expect(_written, contains('are being cleaned'));
  });

  testWidgets('no number, workshop staff, or a refused step: no button', (t) async {
    await _show(t, _Server(_order('in_process', {'customerPhone': ''})));
    expect(find.byTooltip('Message the customer on WhatsApp'), findsNothing);
    await t.tap(find.text('Mark ready'));
    await _wait(t);
    expect(find.textContaining('on WhatsApp'), findsNothing);
    expect(find.text('#0012 → Ready'), findsOneWidget);

    await _show(t, _Server(_order('in_process')), role: 'workshop_staff');
    expect(find.byTooltip('Message the customer on WhatsApp'), findsNothing);

    await _show(t, _Server(_order('in_process'))..refuse = true);
    await t.tap(find.text('Mark ready'));
    await _wait(t);
    expect(_tell, findsNothing);
    expect(find.text('Someone else changed this order'), findsOneWidget);
  });

  testWidgets('small phone, large text, a long name: everything fits', (t) async {
    await _show(t, _Server(_order('in_process', {'customerName': 'Venkataramanasubramanian Iyer'})), size: const Size(320, 640), scale: 1.4);
    await t.tap(find.text('Mark ready'));
    await _wait(t);
    expect(find.textContaining('on WhatsApp'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
}
