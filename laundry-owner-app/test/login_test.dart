import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/config/env.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/auth/login_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Also run with Store Codes on: flutter test --dart-define=DIRECTORY_URL=http://directory.test test/login_test.dart
void main() {
  for (final (size, scale) in const [(Size(320, 568), 1.0), (Size(412, 915), 1.0), (Size(360, 740), 1.6), (Size(900, 700), 1.0)]) {
    testWidgets('sign-in page on $size, text x$scale', (t) async {
      t.view..physicalSize = size..devicePixelRatio = 1;
      addTearDown(t.view.reset);
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      await t.pumpWidget(ProviderScope(
        overrides: [prefsProvider.overrideWithValue(prefs)],
        child: MaterialApp(
          theme: AppTheme.light(useGoogleFonts: false),
          builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: w!),
          home: const LoginScreen(),
        ),
      ));
      for (var i = 0; i < 18; i++) {
        await t.pump(const Duration(milliseconds: 500)); // the whole way from pickup to delivery
      }
      expect(t.takeException(), isNull);
      expect(find.text('Store Code'), Env.usesCompanyCode ? findsOneWidget : findsNothing);
      expect(find.text('Email ID'), findsOneWidget);
      await t.ensureVisible(find.text('Sign in'));
      await t.tap(find.text('Sign in'));
      await t.pump();
      expect(find.text(Env.usesCompanyCode ? 'Enter your store code' : 'Enter your email and password'), findsWidgets);
      await t.pumpWidget(const SizedBox());
    });
  }
}
