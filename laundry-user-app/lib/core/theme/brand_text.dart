import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

/// Montserrat comes with the app (assets/fonts: Regular, Medium, SemiBold, Bold and ExtraBold), so the first launch looks right
/// without internet too. Another weight needs its file there: nothing is downloaded. Call before the app starts.
void useBundledFonts() {
  GoogleFonts.config.allowRuntimeFetching = false;
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(['Montserrat'], await rootBundle.loadString('assets/fonts/OFL.txt'));
  });
}

/// google_fonts keeps every weight of Montserrat as a font of its own, so `style.copyWith(fontWeight: …)` alone would
/// thicken the regular letters instead of using the real bold. These styles pick the right font when they are copied.
class _Brand extends TextStyle {
  _Brand(TextStyle s)
      : super(
          inherit: s.inherit,
          color: s.color,
          backgroundColor: s.backgroundColor,
          fontSize: s.fontSize,
          fontWeight: s.fontWeight,
          fontStyle: s.fontStyle,
          letterSpacing: s.letterSpacing,
          wordSpacing: s.wordSpacing,
          textBaseline: s.textBaseline,
          height: s.height,
          leadingDistribution: s.leadingDistribution,
          locale: s.locale,
          foreground: s.foreground,
          background: s.background,
          shadows: s.shadows,
          fontFeatures: s.fontFeatures,
          fontVariations: s.fontVariations,
          decoration: s.decoration,
          decorationColor: s.decorationColor,
          decorationStyle: s.decorationStyle,
          decorationThickness: s.decorationThickness,
          debugLabel: s.debugLabel,
          fontFamily: s.fontFamily,
          fontFamilyFallback: s.fontFamilyFallback,
          overflow: s.overflow,
        );

  @override
  TextStyle copyWith({
    bool? inherit,
    Color? color,
    Color? backgroundColor,
    double? fontSize,
    FontWeight? fontWeight,
    FontStyle? fontStyle,
    double? letterSpacing,
    double? wordSpacing,
    TextBaseline? textBaseline,
    double? height,
    TextLeadingDistribution? leadingDistribution,
    Locale? locale,
    Paint? foreground,
    Paint? background,
    List<Shadow>? shadows,
    List<FontFeature>? fontFeatures,
    List<FontVariation>? fontVariations,
    TextDecoration? decoration,
    Color? decorationColor,
    TextDecorationStyle? decorationStyle,
    double? decorationThickness,
    String? debugLabel,
    String? fontFamily,
    List<String>? fontFamilyFallback,
    String? package,
    TextOverflow? overflow,
  }) =>
      _fit(super.copyWith(
        inherit: inherit,
        color: color,
        backgroundColor: backgroundColor,
        fontSize: fontSize,
        fontWeight: fontWeight,
        fontStyle: fontStyle,
        letterSpacing: letterSpacing,
        wordSpacing: wordSpacing,
        textBaseline: textBaseline,
        height: height,
        leadingDistribution: leadingDistribution,
        locale: locale,
        foreground: foreground,
        background: background,
        shadows: shadows,
        fontFeatures: fontFeatures,
        fontVariations: fontVariations,
        decoration: decoration,
        decorationColor: decorationColor,
        decorationStyle: decorationStyle,
        decorationThickness: decorationThickness,
        debugLabel: debugLabel,
        fontFamily: fontFamily,
        fontFamilyFallback: fontFamilyFallback,
        package: package,
        overflow: overflow,
      ));

  /// Italics are the upright letters, slanted: there is no italic file
  static TextStyle _fit(TextStyle s) => _isMontserrat(s) ? _Brand(GoogleFonts.montserrat(textStyle: s, fontStyle: FontStyle.normal).copyWith(fontStyle: s.fontStyle)) : s;
}

bool _isMontserrat(TextStyle s) => s.fontFamily?.startsWith('Montserrat') ?? false;

final _made = Expando<TextTheme>();

extension BrandTextTheme on TextTheme {
  /// The same styles, with a real bold when one is asked for with copyWith
  TextTheme get branded {
    TextStyle? b(TextStyle? s) => s == null || !_isMontserrat(s) ? s : _Brand(s);
    return _made[this] ??= TextTheme(
      displayLarge: b(displayLarge),
      displayMedium: b(displayMedium),
      displaySmall: b(displaySmall),
      headlineLarge: b(headlineLarge),
      headlineMedium: b(headlineMedium),
      headlineSmall: b(headlineSmall),
      titleLarge: b(titleLarge),
      titleMedium: b(titleMedium),
      titleSmall: b(titleSmall),
      bodyLarge: b(bodyLarge),
      bodyMedium: b(bodyMedium),
      bodySmall: b(bodySmall),
      labelLarge: b(labelLarge),
      labelMedium: b(labelMedium),
      labelSmall: b(labelSmall),
    );
  }
}
