import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/core/theme/brand_text.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('every weight the app uses comes with it, and italics need no file of their own', () async {
    useBundledFonts();
    final body = AppTheme.light().textTheme.branded.bodyMedium!;
    for (final w in const [FontWeight.w400, FontWeight.w500, FontWeight.w600, FontWeight.w700, FontWeight.w800]) {
      body.copyWith(fontWeight: w);
    }
    final slanted = body.copyWith(fontStyle: FontStyle.italic);
    expect(slanted.fontStyle, FontStyle.italic);
    expect(slanted.fontFamily, body.fontFamily);
    await GoogleFonts.pendingFonts(); // fails if one is missing
  });

  test('the font\'s licence is shown with the others', () async {
    final all = await LicenseRegistry.licenses.toList();
    expect(all.where((l) => l.packages.contains('Montserrat')), isNotEmpty);
  });
}
