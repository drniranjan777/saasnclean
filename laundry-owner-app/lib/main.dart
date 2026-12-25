import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'core/session/company.dart';
import 'core/session/session.dart';
import 'core/session/subscription.dart';
import 'core/theme/brand_text.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  useBundledFonts();
  final prefs = await SharedPreferences.getInstance();
  restoreCountry(savedCountry(prefs));
  if (savedCompany(prefs) case final c?) useCompany(c);
  runApp(ProviderScope(
    overrides: [prefsProvider.overrideWithValue(prefs)],
    // Screens show a "Try again" button themselves; a refused request shouldn't be repeated behind it
    retry: (_, _) => null,
    child: const OwnerApp(),
  ));
}
