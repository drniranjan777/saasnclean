import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:laundry_owner/core/config/env.dart';
import 'package:laundry_owner/core/router/routes.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/auth/splash_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Session extends SessionController {
  _Session(this.on);
  final bool on;
  @override
  Session build() => on ? Session(user: StoreUser({'id': 'u1', 'role': 'admin'})) : const Session();
  @override
  Future<void> check() async {}
}

Future<void> _show(WidgetTester tester, {required Size size, bool signedIn = false, double textScale = 1, bool still = false}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  SharedPreferences.setMockInitialValues({'owner_company': jsonEncode({'code': 'NEXON', 'name': 'Nexonweb Laundry and Dry Cleaning Solutions', 'apiUrl': 'https://x.test/api/v1'})});
  final prefs = await SharedPreferences.getInstance();
  final router = GoRouter(initialLocation: '/start', routes: [
    GoRoute(path: '/start', builder: (_, _) => const SplashScreen()),
    GoRoute(path: Routes.home, builder: (_, _) => const Text('home page')),
    GoRoute(path: Routes.login, builder: (_, _) => const Text('login page')),
  ]);
  await tester.pumpWidget(ProviderScope(
    overrides: [prefsProvider.overrideWithValue(prefs), sessionProvider.overrideWith(() => _Session(signedIn))],
    child: MaterialApp.router(
      theme: AppTheme.light(useGoogleFonts: false),
      routerConfig: router,
      builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(disableAnimations: still), child: child!),
    ),
  ));
  // Pictures are decoded outside the test's own clock
  for (var i = 0; i < 6; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
    await tester.pump();
  }
}

void main() {
  for (final (size, scale) in const [(Size(320, 568), 1.0), (Size(360, 740), 1.5), (Size(412, 915), 1.0), (Size(800, 1280), 1.0), (Size(740, 360), 1.0)]) {
    testWidgets('splash at ${size.width.toInt()}×${size.height.toInt()}, text ×$scale: fits, then opens the login', (tester) async {
      await _show(tester, size: size, textScale: scale);
      await tester.pump(const Duration(milliseconds: 1500));
      expect(find.text(Env.appName), findsOneWidget);
      if (Env.usesCompanyCode) expect(find.textContaining('Nexonweb'), findsOneWidget);
      // The tile stays where the phone's launch screen had it
      expect(tester.getCenter(find.byType(Image).first), Offset(size.width / 2, size.height / 2));
      await tester.pump(const Duration(milliseconds: 1000));
      await tester.pumpAndSettle();
      expect(find.text('login page'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('signed in: straight to Home; with less motion asked for, the water stands still', (tester) async {
    await _show(tester, size: const Size(390, 844), signedIn: true, still: true);
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle(); // would never settle with moving water
    expect(find.text('home page'), findsOneWidget);
  });
}
