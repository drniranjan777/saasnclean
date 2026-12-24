import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'brand_text.dart';

/// NClean POS brand colours, from the logo: the navy of "NCle", the green of "an" and the blues of the wave. The same
/// green and navy as the web panel.
class AppColors {
  AppColors._();
  static const blue = Color(0xFF0067B1); // main buttons, links, selected states
  static const blueDark = Color(0xFF004F8A);
  static const navy = Color(0xFF062C5A); // headings
  static const accent = Color(0xFF00857A); // the one accent: New bill, badges, active tab
  static const accentDeep = Color(0xFF006E65); // accent text on white or on its tint
  static const sky = Color(0xFF02BEFC); // decoration, charts

  static const text = Color(0xFF1B2540);
  static const muted = Color(0xFF64708A);
  static const faint = Color(0xFF98A2B8);
  static const border = Color(0xFFE3E8F2);
  static const bg = Color(0xFFF4F7FC);
  static const surface = Colors.white;
  static const blueTint = Color(0xFFE5F2FC);
  static const accentTint = Color(0xFFE0F5F2);
  static const skyTint = Color(0xFFE3F6FF);

  static const green = Color(0xFF12855B);
  static const greenTint = Color(0xFFE4F6EE);
  static const red = Color(0xFFD5323A);
  static const redTint = Color(0xFFFDEBEC);
  static const amber = Color(0xFFA15C00);
  static const amberTint = Color(0xFFFFF4DC);
  static const violet = Color(0xFF6A3FC4);
  static const violetTint = Color(0xFFF0EAFC);
  static const slate = Color(0xFF55617A);
  static const slateTint = Color(0xFFEDF0F6);

  static const heroGradient = LinearGradient(
    colors: [Color(0xFF062C5A), Color(0xFF004F8A), Color(0xFF0076C2)],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

/// A colour with its light background: status pills, icon tiles, banners.
enum Tone {
  blue(AppColors.blue, AppColors.blueTint),
  accent(AppColors.accentDeep, AppColors.accentTint),
  // Only for states (new, unpaid …): the brand has no orange, and the accent would look like "done"
  orange(Color(0xFFB84A00), Color(0xFFFFF0E6)),
  sky(Color(0xFF0076A8), AppColors.skyTint),
  green(AppColors.green, AppColors.greenTint),
  red(AppColors.red, AppColors.redTint),
  amber(AppColors.amber, AppColors.amberTint),
  violet(AppColors.violet, AppColors.violetTint),
  slate(AppColors.slate, AppColors.slateTint);

  const Tone(this.color, this.tint);
  final Color color;
  final Color tint;
}

class AppTheme {
  AppTheme._();

  /// [useGoogleFonts] is off in widget tests, which can't download fonts.
  static ThemeData light({bool useGoogleFonts = true}) {
    final base = ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: AppColors.blue,
        primary: AppColors.blue,
        secondary: AppColors.accent,
        error: AppColors.red,
        surface: AppColors.surface,
      ),
      scaffoldBackgroundColor: AppColors.bg,
      splashFactory: InkSparkle.splashFactory,
    );
    final text = (useGoogleFonts ? GoogleFonts.montserratTextTheme(base.textTheme) : base.textTheme)
        .apply(bodyColor: AppColors.text, displayColor: AppColors.navy).branded;

    OutlineInputBorder border(Color color, [double width = 1]) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: color, width: width));
    final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));
    final buttonText = text.titleSmall?.copyWith(fontWeight: FontWeight.w700, fontSize: 14.5);

    return base.copyWith(
      textTheme: text,
      appBarTheme: AppBarTheme(
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.navy,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        shadowColor: const Color(0x33000000),
        centerTitle: false,
        titleSpacing: 4,
        titleTextStyle: text.titleMedium?.copyWith(fontWeight: FontWeight.w800, fontSize: 18, color: AppColors.navy),
      ),
      dividerTheme: const DividerThemeData(color: AppColors.border, thickness: 1, space: 1),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        hintStyle: text.bodyMedium?.copyWith(color: AppColors.faint),
        helperMaxLines: 3,
        errorMaxLines: 3,
        helperStyle: text.bodySmall?.copyWith(color: AppColors.muted),
        border: border(AppColors.border),
        enabledBorder: border(AppColors.border),
        disabledBorder: border(AppColors.border),
        focusedBorder: border(AppColors.blue, 1.6),
        errorBorder: border(AppColors.red),
        focusedErrorBorder: border(AppColors.red, 1.6),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.blue,
          foregroundColor: Colors.white,
          disabledBackgroundColor: const Color(0xFFB9C6E0),
          disabledForegroundColor: Colors.white,
          minimumSize: const Size(64, 48),
          padding: const EdgeInsets.symmetric(horizontal: 18),
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.blue,
          minimumSize: const Size(64, 48),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          shape: buttonShape,
          side: const BorderSide(color: Color(0xFFC6D3EC)),
          textStyle: buttonText,
        ),
      ),
      textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: AppColors.blue, textStyle: buttonText)),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: Colors.white,
        selectedColor: AppColors.blueTint,
        side: const BorderSide(color: AppColors.border),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        labelStyle: text.labelLarge,
        showCheckmark: false,
      ),
      switchTheme: SwitchThemeData(
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? AppColors.blue : const Color(0xFFD5DBE8)),
        thumbColor: const WidgetStatePropertyAll(Colors.white),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(backgroundColor: AppColors.blue, foregroundColor: Colors.white),
      tabBarTheme: TabBarThemeData(
        labelColor: AppColors.blue,
        unselectedLabelColor: AppColors.muted,
        indicatorColor: AppColors.accent,
        indicatorSize: TabBarIndicatorSize.label,
        dividerColor: AppColors.border,
        labelStyle: text.labelLarge?.copyWith(fontWeight: FontWeight.w700),
        unselectedLabelStyle: text.labelLarge?.copyWith(fontWeight: FontWeight.w500),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        contentTextStyle: text.bodyMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w600),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        titleTextStyle: text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy),
      ),
    );
  }
}
