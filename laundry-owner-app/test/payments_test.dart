import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/more/more_screen.dart';
import 'package:laundry_owner/features/settings/payments_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Api implements Api {
  final sent = <(String, String, Object?)>[];
  Map<String, dynamic> verified = {};
  String keyId = '';
  Map<String, dynamic> _env(String id) => {
        'config': {'keyId': id},
        'secrets': {for (final k in ['keySecret', 'webhookSecret']) k: {'set': id.isNotEmpty, 'masked': id.isEmpty ? '' : '••••••1234'}},
      };

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async => path == '/admin/payment-gateway'
      ? ApiResult({
          'razorpay': {'enabled': false, 'environment': 'test', 'environments': {'test': _env(keyId), 'live': _env('')}, 'verified': verified, 'webhookUrl': 'https://a-long-server-name.example.com/api/v1/payments/razorpay/webhook'},
          'encryptionKeySet': true,
        }, '')
      : ApiResult(const [], '');
  @override
  Future<ApiResult> put(String path, [Object? body, String? storeId]) async {
    sent.add(('PUT', path, body));
    keyId = 'rzp_test_1';
    return ApiResult(const {}, 'Saved');
  }

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    sent.add(('POST', path, body));
    verified = {'test': '2026-12-24T00:00:00Z'};
    return ApiResult(const {}, 'Razorpay test keys verified');
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

Future<void> _show(WidgetTester t, _Api api, Widget screen, {String role = 'admin'}) async {
  SharedPreferences.setMockInitialValues({'owner_user': jsonEncode({'id': 'u', 'name': 'Asha', 'role': role, if (role != 'admin') 'location': {'id': 's', 'name': 'S'}})});
  final prefs = await SharedPreferences.getInstance();
  t.view.physicalSize = const Size(360, 1700);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(ProviderScope(
    retry: (_, _) => null,
    overrides: [prefsProvider.overrideWithValue(prefs), apiProvider.overrideWithValue(api)],
    child: MaterialApp(
      theme: AppTheme.light(useGoogleFonts: false),
      builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: const TextScaler.linear(1.3)), child: child!),
      home: screen,
    ),
  ));
  await t.pump(const Duration(milliseconds: 300));
}

FilledButton _button(WidgetTester t, String label) => t.widget(find.ancestor(of: find.text(label), matching: find.byWidgetPredicate((w) => w is FilledButton)));

void main() {
  testWidgets('keys are saved, tested, and only then can go live', (t) async {
    final api = _Api();
    await _show(t, api, const PaymentsScreen());
    expect(_button(t, 'Go live').onPressed, isNull);

    await t.enterText(find.byKey(const ValueKey('test.keyId')), ' rzp_test_1 ');
    await t.enterText(find.byKey(const ValueKey('test.keySecret')), 's3cret');
    await t.pump();
    await t.tap(find.text('Save keys'));
    await t.pump(const Duration(milliseconds: 300));
    // Only what was typed is sent: the live keys and the missing webhook secret stay as they are
    expect(api.sent.single.$2, '/admin/payment-gateway');
    expect(api.sent.single.$3, {'environments': {'test': {'config': {'keyId': 'rzp_test_1'}, 'secrets': {'keySecret': 's3cret'}}}});
    expect(find.text('s3cret'), findsNothing);
    expect(find.text('Saved'), findsWidgets);

    await t.tap(find.text('Test these keys'));
    await t.pump(const Duration(milliseconds: 300));
    expect(api.sent.last.$2, '/admin/payment-gateway/test');
    expect(api.sent.last.$3, {'environment': 'test'});
    expect(find.text('Test keys ✓'), findsOneWidget);
    expect(_button(t, 'Go live').onPressed, isNotNull);
    await t.pump(const Duration(seconds: 6));
  });

  testWidgets('only the owner has Online payments, and SMS settings are nowhere', (t) async {
    await _show(t, _Api(), const MoreScreen());
    expect(find.text('Online payments'), findsOneWidget);
    expect(find.textContaining('SMS'), findsNothing);
    await t.pumpWidget(const SizedBox());
    await _show(t, _Api(), const MoreScreen(), role: 'manager');
    expect(find.text('Online payments'), findsNothing);
    await t.pumpWidget(const SizedBox());
  });
}
