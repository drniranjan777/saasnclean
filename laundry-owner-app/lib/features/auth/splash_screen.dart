import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/config/env.dart';
import '../../core/router/routes.dart';
import '../../core/session/company.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/kit.dart';

/// Opens on the same navy and white tile as the phone's own launch screen (android/…/launch_background.xml), so nothing
/// jumps: then the colours of the brand, the logo's waves, the name and the store come in.
class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key, this.duration = const Duration(milliseconds: 2000)});

  final Duration duration;

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen> with TickerProviderStateMixin {
  late final _intro = AnimationController(vsync: this, duration: widget.duration);
  late final _water = AnimationController(vsync: this, duration: const Duration(seconds: 6));

  @override
  void initState() {
    super.initState();
    ref.read(sessionProvider.notifier).check();
    WidgetsBinding.instance.deferFirstFrame();
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  /// The phone's launch screen stays until the logo can be drawn, and only then does the animation start: on a slow phone
  /// it would otherwise be over before anything is seen.
  Future<void> _open() async {
    try {
      await precacheImage(const AssetImage('assets/images/logo_mark.png'), context).timeout(const Duration(seconds: 1));
    } catch (_) {
      // A slow picture must not block the app
    }
    WidgetsBinding.instance.allowFirstFrame();
    if (!mounted) return;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted) return;
    unawaited(_intro.forward().whenComplete(() {
      if (mounted) context.go(ref.read(sessionProvider).signedIn ? Routes.home : Routes.login);
    }));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // People who asked their phone for less motion get still water
    if (MediaQuery.disableAnimationsOf(context)) {
      _water.stop();
    } else if (!_water.isAnimating) {
      _water.repeat();
    }
  }

  @override
  void dispose() {
    _intro.dispose();
    _water.dispose();
    super.dispose();
  }

  Animation<double> _part(double from, double to, [Curve curve = Curves.easeOutCubic]) => CurvedAnimation(parent: _intro, curve: Interval(from, to, curve: curve));

  @override
  Widget build(BuildContext context) {
    final store = savedCompany(ref.watch(prefsProvider))?.name;
    final colours = _part(0, 0.3), rings = _part(0.08, 0.55), words = _part(0.2, 0.5), foot = _part(0.35, 0.65);
    return AnnotatedRegion(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AppColors.navy,
        body: Stack(fit: StackFit.expand, children: [
          FadeTransition(opacity: colours, child: const DecoratedBox(decoration: BoxDecoration(gradient: AppColors.heroGradient))),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: MediaQuery.sizeOf(context).height * 0.27,
            child: SlideTransition(
              position: Tween(begin: const Offset(0, 1), end: Offset.zero).animate(_part(0.05, 0.6)),
              child: CustomPaint(painter: _Waves(_water)),
            ),
          ),
          // The rings and the tile keep the centre of the screen, where the launch screen had the tile
          Center(child: CustomPaint(size: const Size.square(230), painter: _Rings(rings))),
          const Center(child: _Tile()),
          Align(
            alignment: Alignment.center,
            child: FractionalTranslation(
              translation: const Offset(0, 0.5),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 128, 24, 0),
                child: FadeTransition(
                  opacity: words,
                  child: SlideTransition(
                    position: Tween(begin: const Offset(0, 0.25), end: Offset.zero).animate(words),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(Env.appName, textAlign: TextAlign.center, style: context.text.headlineMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                      const SizedBox(height: 6),
                      Text('Your laundry business, in one place', textAlign: TextAlign.center, style: context.text.bodyMedium?.copyWith(color: const Color(0xFFCFE6F8), fontWeight: FontWeight.w500)),
                    ]),
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(32, 0, 32, 30),
                child: FadeTransition(
                  opacity: foot,
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    if (store != null) ...[
                      Row(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.storefront_rounded, color: Colors.white, size: 18),
                        const SizedBox(width: 8),
                        Flexible(child: Text(store, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                      ]),
                      const SizedBox(height: 14),
                    ],
                    SizedBox(
                      width: 132,
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(3),
                        child: AnimatedBuilder(
                          animation: _intro,
                          builder: (_, _) => LinearProgressIndicator(
                            value: Curves.easeInOut.transform(_intro.value),
                            minHeight: 4,
                            color: Colors.white,
                            backgroundColor: Colors.white.withValues(alpha: 0.28),
                            semanticsLabel: 'Opening ${Env.appName}',
                          ),
                        ),
                      ),
                    ),
                  ]),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

/// 112 wide with corners of 30, like launch_logo.png
class _Tile extends StatelessWidget {
  const _Tile();

  @override
  Widget build(BuildContext context) => Container(
        width: 112,
        height: 112,
        padding: const EdgeInsets.all(17),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(30),
          boxShadow: const [BoxShadow(color: Color(0x40001433), blurRadius: 32, offset: Offset(0, 14))],
        ),
        child: Image.asset('assets/images/logo_mark.png', excludeFromSemantics: true),
      );
}

/// Two thin rings that open around the tile
class _Rings extends CustomPainter {
  _Rings(this.t) : super(repaint: t);
  final Animation<double> t;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    for (final (r, alpha) in const [(84.0, 0.20), (110.0, 0.10)]) {
      canvas.drawCircle(c, 60 + (r - 60) * t.value, Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4
        ..color = Colors.white.withValues(alpha: alpha * t.value));
    }
  }

  @override
  bool shouldRepaint(_Rings old) => old.t != t;
}

/// The logo's waves along the bottom, slowly moving
class _Waves extends CustomPainter {
  _Waves(this.t) : super(repaint: t);
  final Animation<double> t;

  @override
  void paint(Canvas canvas, Size size) {
    void wave(double level, double height, double shift, Color color) {
      final p = Path()..moveTo(0, size.height);
      for (var x = 0.0; x <= size.width + 8; x += 8) {
        p.lineTo(x, size.height * level + math.sin(x / size.width * math.pi * 1.7 + shift + t.value * 2 * math.pi) * size.height * height);
      }
      p
        ..lineTo(size.width + 8, size.height)
        ..close();
      canvas.drawPath(p, Paint()..color = color);
    }

    wave(0.24, 0.10, 0.4, AppColors.sky.withValues(alpha: 0.22));
    wave(0.42, 0.09, 2.2, const Color(0xFF0086D6).withValues(alpha: 0.55));
    wave(0.62, 0.07, 4.0, AppColors.blue);
  }

  @override
  bool shouldRepaint(_Waves old) => old.t != t;
}
