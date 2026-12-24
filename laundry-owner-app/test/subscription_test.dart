import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/app.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/session/subscription.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:laundry_owner/features/settings/payments_screen.dart';
import 'package:laundry_owner/features/subscription/subscription_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _uae = {'code': 'AE', 'symbol': 'AED ', 'utcOffset': '+04:00'};
Map<String, dynamic> _plan(String p, num price) => {'period': p, 'label': p == 'yearly' ? 'Yearly' : 'Monthly', 'price': price, 'currency': 'INR', 'symbol': '₹'};

class _Api implements Api {
  Map<String, dynamic> sub = {'status': 'ended', 'locked': true, 'warn': false, 'daysLeft': 0, 'endsOn': '2026-12-20', 'country': {'code': 'IN', 'symbol': '₹', 'utcOffset': '+05:30'}, 'canPayOnline': true, 'plans': [_plan('monthly', 1000), _plan('yearly', 9000)], 'payments': []};
  Map<String, dynamic> gateways = {};
  final sent = <(String, Object?)>[];

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async => switch (path) {
        '/admin/store-subscription' => ApiResult(sub, ''),
        '/admin/payment-gateway' => ApiResult(gateways, ''),
        _ => ApiResult(const {}, ''),
      };

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    sent.add((path, body));
    if (path.endsWith('/order')) return ApiResult({'orderId': 'order_1', 'amount': 900000, 'currency': 'INR', 'key': 'k'}, '');
    if (path.endsWith('/verify')) return ApiResult(sub = {...sub, 'status': 'active', 'locked': false, 'endsOn': '2027-12-24', 'daysLeft': 365}, 'Payment received. Your subscription is renewed.');
    return ApiResult(sub, 'No new payment found yet.');
  }

  @override
  Future<ApiResult> put(String path, [Object? body, String? storeId]) async {
    sent.add((path, body));
    return ApiResult(const {}, 'Saved');
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

Future<ProviderContainer> _box(_Api api, {String role = 'admin', Map<String, Object> more = const {}, PayWithRazorpay? pay}) async {
  SharedPreferences.setMockInitialValues({'owner_user': jsonEncode({'id': 'u', 'name': 'Asha', 'role': role, if (role != 'admin') 'location': {'id': 's', 'name': 'S'}}), ...more});
  final prefs = await SharedPreferences.getInstance();
  return ProviderContainer(retry: (_, _) => null, overrides: [
    prefsProvider.overrideWithValue(prefs),
    apiProvider.overrideWithValue(api),
    if (pay != null) razorpayProvider.overrideWithValue(pay),
  ]);
}

Future<void> _show(WidgetTester t, ProviderContainer box, Widget home) async {
  t.view.physicalSize = const Size(360, 1800);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(UncontrolledProviderScope(container: box, child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: home)));
  await t.pump(const Duration(milliseconds: 300));
}

void main() {
  tearDown(() => useCountry({'symbol': '₹', 'utcOffset': '+05:30'}));

  test('currency and clock of another country', () {
    final late = DateTime.utc(2026, 12, 24, 19);
    expect((rupees(120580.5), istToday(late)), ('₹1,20,580.50', '2026-12-25'));
    useCountry(_uae);
    expect(rupees(120580.5), 'AED 120,580.50');
    expect(rupees(1234567), 'AED 1,234,567');
    expect(rupeesShort(1200000), 'AED 1.2M');
    expect(istToday(late), '2026-12-24');
    useCountry({'symbol': r'$', 'utcOffset': '-05:00'});
    expect(istToday(DateTime.utc(2026, 12, 24, 4)), '2026-12-23');
    useCountry({}); // an answer without a country changes nothing
    expect(currencySymbol, r'$');
  });

  test('the server\'s answer is kept for the next start', () async {
    final api = _Api()..sub = {'status': 'trial', 'locked': true, 'country': _uae};
    final box = await _box(api);
    await box.read(subscriptionProvider.notifier).load();
    final prefs = box.read(prefsProvider);
    expect(prefs.getBool('owner_locked'), isTrue);
    useCountry({'symbol': '₹', 'utcOffset': '+05:30'});
    restoreCountry(savedCountry(prefs));
    expect((currencySymbol, storeOffset), ('AED ', '+04:00'));
    box.dispose();
  });

  testWidgets('owner renews from the lock screen', (t) async {
    final api = _Api();
    final box = await _box(api, pay: (order, {required description, email}) async => {'razorpayOrderId': order['orderId'] as String, 'razorpayPaymentId': 'pay_1', 'razorpaySignature': 's'});
    await _show(t, box, const LockScreen());
    expect(find.textContaining('Your subscription has ended (on 20 Dec 2026)'), findsOneWidget);
    expect(find.text('₹9,000 for one year'), findsOneWidget);
    expect(find.text('Save 25%'), findsOneWidget);
    await t.tap(find.text('Choose and pay').last);
    await t.pump(const Duration(milliseconds: 300));
    expect(api.sent.map((s) => s.$1), ['/admin/store-subscription/order', '/admin/store-subscription/verify']);
    expect(api.sent.first.$2, {'period': 'yearly'});
    expect(box.read(subscriptionProvider)!.locked, isFalse);
    expect(find.text('Payment received. Your subscription is renewed.'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
    box.dispose();
  });

  testWidgets('the tax on top and what is paid in all', (t) async {
    final api = _Api()
      ..sub = {
        'status': 'trial', 'locked': false, 'canPayOnline': true, 'payments': [],
        'plans': [{..._plan('monthly', 1500), 'taxPercent': 18, 'taxName': 'GST', 'total': 1770}, {..._plan('yearly', 1199), 'symbol': 'AED ', 'taxPercent': 0, 'total': 1199}],
      };
    final box = await _box(api);
    await _show(t, box, const Scaffold(body: SubscriptionScreen()));
    expect(find.text('₹1,500 for one month'), findsOneWidget);
    expect(find.text('Plus 18% GST: you pay ₹1,770'), findsOneWidget);
    expect(find.text('AED 1,199 for one year'), findsOneWidget);
    expect(find.textContaining('you pay'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
    box.dispose();
  });

  testWidgets('closing Razorpay without paying changes nothing', (t) async {
    final api = _Api();
    final box = await _box(api, pay: (order, {required description, email}) async => null);
    await _show(t, box, const LockScreen());
    await t.tap(find.text('Choose and pay').first);
    await t.pump(const Duration(milliseconds: 300));
    expect(api.sent.length, 1);
    expect(find.textContaining('being confirmed'), findsNothing);
    await t.pumpWidget(const SizedBox());
    box.dispose();
  });

  testWidgets('the whole app is locked for staff too, and opens again', (t) async {
    final api = _Api();
    final box = await _box(api, role: 'manager');
    t.view.physicalSize = const Size(400, 900);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(UncontrolledProviderScope(container: box, child: const OwnerApp()));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text("The store's subscription has ended"), findsOneWidget);
    expect(find.text('Choose and pay'), findsNothing);
    api.sub = {'status': 'active', 'locked': false, 'warn': false, 'daysLeft': 20, 'country': {}};
    await box.read(subscriptionProvider.notifier).load();
    await t.pump();
    expect(find.text("The store's subscription has ended"), findsNothing);
    await t.pumpWidget(const SizedBox());
    await t.pump(const Duration(seconds: 3));
    box.dispose();
  });

  test('who is warned', () {
    StoreSubscription s(int days) => StoreSubscription({'status': 'trial', 'warn': true, 'daysLeft': days});
    expect(SubscriptionWarning.shows(s(6), owner: true), isTrue);
    expect(SubscriptionWarning.shows(s(6), owner: false), isFalse);
    expect(SubscriptionWarning.shows(s(3), owner: false), isTrue);
    expect((s(0).warning, s(1).warning, s(5).warning), ('Your free trial ends today.', 'Your free trial ends tomorrow.', 'Your free trial ends in 5 days.'));
  });

  testWidgets('the gateways of the country, each with its own keys', (t) async {
    Map<String, dynamic> g(String p, {bool inUse = false}) => {'provider': p, 'enabled': inUse, 'inUse': inUse, 'environment': 'test', 'environments': {'test': {}, 'live': {}}, 'verified': {}};
    final api = _Api()..gateways = {'gateways': [g('paytabs'), g('telr'), g('stripe')], 'encryptionKeySet': true};
    final box = await _box(api);
    await _show(t, box, const PaymentsScreen());
    expect(find.text('Your PayTabs keys'), findsOneWidget);
    await t.tap(find.text('Telr'));
    await t.pump(const Duration(milliseconds: 300));
    await t.enterText(find.byKey(const ValueKey('test.storeId')), '123');
    await t.enterText(find.byKey(const ValueKey('test.authKey')), 'a');
    await t.pump();
    await t.tap(find.text('Save keys'));
    await t.pump(const Duration(milliseconds: 300));
    expect(api.sent.single.$1, '/admin/payment-gateway/telr');
    expect(api.sent.single.$2, {'environments': {'test': {'config': {'storeId': '123'}, 'secrets': {'authKey': 'a'}}}});
    expect(find.text('Webhook'), findsNothing);
    await t.pump(const Duration(seconds: 6));
    await t.pumpWidget(const SizedBox());
    box.dispose();
  });
}
