import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:istreecare_user/core/network/api_exception.dart';
import 'package:istreecare_user/core/router/app_router.dart';
import 'package:istreecare_user/core/storage/prefs.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/features/auth/application/session_controller.dart';
import 'package:istreecare_user/features/onboarding/data/onboarding_repository.dart';
import 'package:istreecare_user/features/onboarding/presentation/splash_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Session extends SessionController {
  @override
  SessionState build() => const SessionState.signedOut();
  @override
  Future<void> restore() async {}
}

/// Answers with [config], or fails the first [failures] times
class _Config extends AppConfigController {
  _Config(this.config, this.failures);
  final AppConfig config;
  int failures;
  @override
  Future<AppConfig> load() async {
    await Future<void>.delayed(const Duration(milliseconds: 10)); // a server is never instant
    if (failures-- > 0) throw ApiException('No internet connection');
    return state = config;
  }
}

Future<void> _show(WidgetTester tester, {Size size = const Size(390, 844), double textScale = 1, AppConfig config = const AppConfig(tagline: 'Fresh clothes, picked up and delivered'), int failures = 0, String? lastTagline}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  SharedPreferences.setMockInitialValues({PrefKeys.onboardingSeen: true, PrefKeys.tagline: ?lastTagline});
  final prefs = await SharedPreferences.getInstance();
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, _) => const SplashScreen()),
    GoRoute(path: Routes.signIn, builder: (_, _) => const Text('sign in page')),
    GoRoute(path: Routes.blocked, builder: (_, s) => Text('blocked: ${s.uri.queryParameters['reason']}')),
  ]);
  await tester.pumpWidget(ProviderScope(
    overrides: [
      sharedPrefsProvider.overrideWithValue(prefs),
      sessionProvider.overrideWith(_Session.new),
      appConfigProvider.overrideWith(() => _Config(config, failures)),
    ],
    child: MaterialApp.router(theme: AppTheme.light(useGoogleFonts: false), routerConfig: router),
  ));
  // Pictures are decoded outside the test's own clock
  for (var i = 0; i < 8; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 60)));
    await tester.pump();
  }
}

void main() {
  for (final (size, scale) in const [(Size(320, 568), 1.0), (Size(360, 740), 1.4), (Size(412, 915), 1.0), (Size(800, 1280), 1.0)]) {
    testWidgets('splash at ${size.width.toInt()}×${size.height.toInt()}, text ×$scale: the store\'s tagline shows and fits, then sign in', (tester) async {
      await _show(tester, size: size, textScale: scale);
      for (var i = 0; i < 15; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final tagline = find.text('Fresh clothes, picked up and delivered');
      expect(tagline, findsOneWidget);
      expect(tester.getBottomLeft(tagline).dy, lessThan(tester.getTopLeft(find.text('Pickup')).dy));
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      expect(find.text('sign in page'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('no internet: the reason and Try again, which opens the app', (tester) async {
    await _show(tester, failures: 1);
    await tester.pump(const Duration(seconds: 3));
    expect(find.text('No internet connection'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(find.text('sign in page'), findsOneWidget);
  });

  testWidgets('the tagline of last time shows while the server has not answered', (tester) async {
    await _show(tester, failures: 1, lastTagline: 'Washed with care');
    await tester.pump(const Duration(seconds: 3));
    expect(find.text('Washed with care'), findsOneWidget);
  });

  testWidgets('maintenance on the server closes the app', (tester) async {
    await _show(tester, config: const AppConfig(maintenanceMode: true));
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(find.text('blocked: maintenance'), findsOneWidget);
  });
}
