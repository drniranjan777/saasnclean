import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:istreecare_user/core/network/api_client.dart';
import 'package:istreecare_user/core/storage/prefs.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/core/utils/format.dart';
import 'package:istreecare_user/core/utils/validators.dart';
import 'package:istreecare_user/features/address/data/address_repository.dart';
import 'package:istreecare_user/features/address/presentation/address_form_screen.dart';
import 'package:istreecare_user/features/auth/presentation/sign_in_screen.dart';
import 'package:istreecare_user/features/location/presentation/choose_location_screen.dart';
import 'package:istreecare_user/features/onboarding/data/onboarding_repository.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// GET /onboarding/app-config of a server with STORE_COUNTRY=AE
const _uae = <String, dynamic>{
  'country': 'AE', 'currencySymbol': 'AED ',
  'phone': {'dial': '971', 'digits': 9, 'mobile': r'5\d{8}', 'trunk': '0', 'example': '50 123 4567', 'groups': [2, 3, 4]},
  'tax': {'name': 'VAT', 'id': 'TRN', 'rate': 5, 'split': false},
  'regions': ['Abu Dhabi', 'Dubai', 'Sharjah'],
};

class _Server implements HttpClientAdapter {
  Map<String, dynamic> config = _uae;
  final asked = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    asked.add('${o.path} ${jsonEncode(o.data)}');
    final data = switch (o.path) {
      '/onboarding/app-config' => config,
      '/location/serviceable-areas' => [{'pincode': 'Al Barsha', 'area': 'Al Barsha', 'city': 'Dubai', 'state': 'Dubai'}, {'pincode': 'Al Nahda', 'area': 'Al Nahda', 'city': 'Sharjah', 'state': 'Sharjah'}],
      _ => {'isServiceable': false, 'pincode': 'Al Nahda', 'message': 'We are expanding soon'},
    };
    return ResponseBody.fromString(jsonEncode({'success': true, 'data': data}), 200, headers: {'content-type': ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

Future<(ProviderContainer, _Server)> _start([Map<String, dynamic> config = _uae]) async {
  SharedPreferences.setMockInitialValues({});
  final server = _Server()..config = config;
  final box = ProviderContainer(overrides: [
    sharedPrefsProvider.overrideWithValue(await SharedPreferences.getInstance()),
    dioProvider.overrideWithValue(Dio(BaseOptions(baseUrl: 'http://uae.test'))..httpClientAdapter = server),
  ]);
  addTearDown(box.dispose);
  return (box, server);
}

void main() {
  tearDown(() {
    currencySymbol = '₹';
    storePhone = const PhoneRule();
    taxName = 'GST';
    storeRegions = const [];
  });

  test('a UAE server: +971 mobiles, VAT and areas', () async {
    final (box, _) = await _start();
    await box.read(appConfigProvider.notifier).load();
    for (final typed in ['501234567', '0501234567', '+971 50 123 4567', '00971501234567']) {
      expect((Validators.mobile(typed), Validators.normaliseMobile(typed)), (null, '501234567'), reason: typed);
    }
    expect(Validators.mobile('9876543210'), Validators.invalidMobile);
    expect((storePhone.label('501234567'), storePhone.flag, taxName, rupees(84)), ('+971 50 123 4567', '🇦🇪', 'VAT', 'AED 84'));
    expect((Validators.pincode('Al Barsha'), Validators.pincode(' ')), (null, 'Please choose your area'));
    const home = Address(id: 'a', fullName: 'Aisha', addressLine: 'Villa 12', city: 'Dubai', pincode: 'Al Barsha', label: 'Home');
    expect(home.oneLine, 'Villa 12, Al Barsha, Dubai');
  });

  test('a server that says nothing about the country stays Indian', () async {
    final (box, _) = await _start({'minimumAppVersion': '1.0.0'});
    await box.read(appConfigProvider.notifier).load();
    expect((Validators.mobile('+91 98765 43210'), storePhone.label('9876543210'), taxName, usesAreas), (null, '+91 9876543210', 'GST', false));
    expect(Validators.pincode('Al Barsha'), isNotNull);
  });

  testWidgets('sign in shows the flag and +971; the area is picked from a list', (t) async {
    final (box, server) = await _start();
    await t.runAsync(() => box.read(appConfigProvider.notifier).load());
    Widget app(Widget home) => UncontrolledProviderScope(container: box, child: MaterialApp.router(
        key: UniqueKey(), theme: AppTheme.light(useGoogleFonts: false), routerConfig: GoRouter(routes: [GoRoute(path: '/', builder: (_, _) => home)])));
    await t.pumpWidget(app(const SignInScreen()));
    expect((find.text('+971').evaluate().length, find.text('🇦🇪').evaluate().length), (1, 1));

    await t.pumpWidget(app(const ChooseLocationScreen()));
    await t.pumpAndSettle();
    expect(find.text('Use my Current location'), findsNothing);
    await t.tap(find.text('Apply'));
    await t.pump();
    expect(find.text('Please choose your area'), findsOneWidget);
    await t.tap(find.text('Choose your area'));
    await t.pump(const Duration(milliseconds: 400));
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await t.pumpAndSettle();
    expect(find.text('Al Barsha'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'sharjah');
    await t.pump();
    expect(find.text('Al Barsha'), findsNothing);
    await t.tap(find.text('Al Nahda'));
    await t.pumpAndSettle();
    expect(find.text('Al Nahda, Sharjah'), findsOneWidget);
    await t.tap(find.text('Apply'));
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await t.pumpAndSettle();
    expect(server.asked.last, '/location/check-pincode {"pincode":"Al Nahda"}');
    expect(find.text("We're not in Al Nahda yet"), findsOneWidget);

    await t.pumpWidget(app(const AddressFormScreen()));
    await t.pumpAndSettle();
    expect((find.text('Area').evaluate().length, find.text('Pin code').evaluate().length, find.text('State').evaluate().length), (1, 0, 0));
  });
}
