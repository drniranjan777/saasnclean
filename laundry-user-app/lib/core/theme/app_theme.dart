import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'brand_text.dart';

/// The client's brand colours, set in `clients/<code>/client.json`. The defaults are The Laundry Store's, sampled from its
/// logo: royal blue "Laundry", orange "Store", sky-blue water, and the navy of the tagline.
class AppColors {
  AppColors._();
  static const primary = Color(int.fromEnvironment('C_primary', defaultValue: 0xFF0B44A8)); // royal blue: main buttons, links, selected states
  static const primaryDark = Color(int.fromEnvironment('C_primaryDark', defaultValue: 0xFF08338A));
  static const secondary = Color(int.fromEnvironment('C_secondary', defaultValue: 0xFF0A1C56)); // navy: headings, icons
  static const blue = Color(int.fromEnvironment('C_blue', defaultValue: 0xFF0A6BD6)); // brighter blue: gradients, the current tracker step
  static const sky = Color(int.fromEnvironment('C_sky', defaultValue: 0xFF00B4FA)); // decoration only
  static const skyDeep = Color(int.fromEnvironment('C_skyDeep', defaultValue: 0xFF0076A8)); // sky-toned text and icons
  static const accent = Color(int.fromEnvironment('C_accent', defaultValue: 0xFFFF6000)); // orange, for decoration
  static const accentDeep = Color(int.fromEnvironment('C_accentDeep', defaultValue: 0xFFD94F00)); // orange behind white text, active tab
  static const accentText = Color(int.fromEnvironment('C_accentText', defaultValue: 0xFFC24500)); // small orange text on white or on accentTint

  static const headerTop = Color(int.fromEnvironment('C_headerTop', defaultValue: 0xFF08286F)); // darkest end of headers
  static const accentFrom = Color(int.fromEnvironment('C_accentFrom', defaultValue: 0xFFF05A00)); // orange promo cards
  static const accentTo = Color(int.fromEnvironment('C_accentTo', defaultValue: 0xFFC94700));

  static const text = Color(0xFF1B2540);
  static const textMuted = Color(0xFF5C6882);
  static const hint = Color(0xFF98A2B8);
  static const border = Color(0xFFE3E8F2);
  static const surface = Colors.white;
  static const surfaceMuted = Color(0xFFF4F7FC); // page background
  static const primaryTint = Color(int.fromEnvironment('C_primaryTint', defaultValue: 0xFFE9F0FE));
  static const accentTint = Color(int.fromEnvironment('C_accentTint', defaultValue: 0xFFFFF0E6));
  static const skyTint = Color(int.fromEnvironment('C_skyTint', defaultValue: 0xFFE3F6FF));

  static const error = Color(0xFFD5323A);
  static const success = Color(0xFF12855B);
  static const successTint = Color(0xFFE4F6EE);
  static const warning = Color(0xFFA15C00);
  static const warningTint = Color(0xFFFFF4DC);
  static const violet = Color(0xFF6A3FC4);
  static const violetTint = Color(0xFFF0EAFC);

  /// For headers and promo cards.
  static const brandGradient = LinearGradient(
    colors: [headerTop, primary, blue],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

class AppTheme {
  AppTheme._();

  /// [useGoogleFonts] is off in widget tests, which can't download fonts.
  static ThemeData light({bool useGoogleFonts = true}) {
    final base = ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: AppColors.primary,
        primary: AppColors.primary,
        secondary: AppColors.accent,
        error: AppColors.error,
        surface: AppColors.surface,
      ),
      scaffoldBackgroundColor: AppColors.surfaceMuted,
    );
    final textTheme = (useGoogleFonts ? GoogleFonts.montserratTextTheme(base.textTheme) : base.textTheme)
        .apply(bodyColor: AppColors.text, displayColor: AppColors.text).branded;

    OutlineInputBorder border(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: color, width: width),
        );
    final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
    final buttonText = textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700);

    return base.copyWith(
      textTheme: textTheme,
      appBarTheme: AppBarTheme(
        backgroundColor: AppColors.surfaceMuted,
        foregroundColor: AppColors.secondary,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: true,
        titleTextStyle: textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: AppColors.secondary),
      ),
      dividerTheme: const DividerThemeData(color: AppColors.border),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
        hintStyle: textTheme.bodyLarge?.copyWith(color: AppColors.hint),
        border: border(const Color(0xFFD3DBEA)),
        enabledBorder: border(const Color(0xFFD3DBEA)),
        focusedBorder: border(AppColors.primary, 1.6),
        errorBorder: border(AppColors.error),
        focusedErrorBorder: border(AppColors.error, 1.6),
        errorStyle: textTheme.bodyMedium?.copyWith(color: AppColors.error),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: const Color(0xFF8FA6D3),
          disabledForegroundColor: Colors.white,
          minimumSize: const Size.fromHeight(54),
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.primary,
          backgroundColor: Colors.white,
          minimumSize: const Size.fromHeight(54),
          shape: buttonShape,
          side: const BorderSide(color: Color(0xFFC6D3EC)),
          textStyle: buttonText,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: AppColors.primary,
          textStyle: textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w600),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: AppColors.secondary,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: AppColors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    );
  }
}
