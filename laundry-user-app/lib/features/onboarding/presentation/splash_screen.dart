import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/env.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/router/app_router.dart';
import '../../../core/storage/prefs.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/validators.dart';
import '../../auth/application/session_controller.dart';
import '../../location/data/location_repository.dart';
import '../data/onboarding_repository.dart';
import '../../../core/theme/brand_text.dart';

/// The splash: a washing machine's door. It starts as the phone's own launch screen (the client's mark on white); then the
/// mark gives way to fresh laundry behind the glass, water moves in it, and the ring around it fills while the app checks
/// the backend (maintenance, force update) and restores the session. Below: the client's logo and the store's tagline.
class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key, this.duration = const Duration(milliseconds: 2200)});

  /// How long the ring takes to fill; the splash stays at least this long.
  final Duration duration;

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen> with TickerProviderStateMixin {
  static const _mark = AssetImage('assets/images/logo_mark.png');
  static const _logo = AssetImage('assets/images/logo_wordmark.png');
  static const _art = AssetImage('assets/images/art_splash.webp');

  String? _error;
  late final AnimationController _intro = AnimationController(vsync: this, duration: widget.duration);
  late final AnimationController _water = AnimationController(vsync: this, duration: const Duration(seconds: 4));

  /// Completes once the splash has been on screen for [SplashScreen.duration]
  final _filled = Completer<void>();
  bool _slow = false;

  @override
  void initState() {
    super.initState();
    _start();
    WidgetsBinding.instance.deferFirstFrame();
    WidgetsBinding.instance.addPostFrameCallback((_) => _reveal());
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

  /// The phone's launch screen stays until the pictures are decoded, so the mark never blinks; then this keeps the splash up for the full duration (wall clock, so slow
  /// first frames don't cut it short).
  Future<void> _reveal() async {
    try {
      await Future.wait([for (final i in const [_mark, _logo, _art]) precacheImage(i, context)]).timeout(const Duration(milliseconds: 1500));
    } catch (_) {
      // A missing or slow picture must not block the app
    }
    WidgetsBinding.instance.allowFirstFrame();
    if (!mounted) return;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted) return;
    _intro.forward();
    await Future<void>.delayed(widget.duration);
    if (!_filled.isCompleted) _filled.complete();
  }

  @override
  void dispose() {
    _intro.dispose();
    _water.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() => _error = null);
    try {
      final config = await ref.read(appConfigProvider.notifier).load();
      unawaited(ref.read(sharedPrefsProvider).setString(PrefKeys.tagline, config.tagline)); // for the next time, before the server answers
      if (config.maintenanceMode) return await _go('${Routes.blocked}?reason=maintenance');
      if (config.forceUpdate || Validators.isOlderVersion(Env.appVersion, config.minimumAppVersion)) {
        return await _go('${Routes.blocked}?reason=update');
      }
      await ref.read(sessionProvider.notifier).restore();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
      return;
    }

    _go(
      launchRoute(
        onboardingSeen: ref.read(sharedPrefsProvider).getBool(PrefKeys.onboardingSeen) ?? false,
        session: ref.read(sessionProvider),
        area: ref.read(serviceAreaProvider),
      ),
    );
  }

  /// Leaves the splash once the ring has filled.
  Future<void> _go(String route) async {
    // Still opening when the ring is full: keep something moving
    unawaited(
      _filled.future.then((_) => Future<void>.delayed(const Duration(milliseconds: 400))).then((_) {
        if (mounted) setState(() => _slow = true);
      }),
    );
    await _filled.future;
    if (mounted) context.go(route);
  }

  Animation<double> _part(double from, double to, [Curve curve = Curves.easeOutCubic]) => CurvedAnimation(parent: _intro, curve: Interval(from, to, curve: curve));

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    final size = MediaQuery.sizeOf(context);
    final door = math.min(size.width * 0.66, size.height * 0.34).clamp(170.0, 300.0);
    final up = size.height * 0.11;
    final tagline = ref.watch(appConfigProvider)?.tagline ?? ref.read(sharedPrefsProvider).getString(PrefKeys.tagline) ?? '';
    final open = _part(0.05, 0.4), words = _part(0.28, 0.55), foot = _part(0.4, 0.65);
    return Scaffold(
      backgroundColor: Colors.white,
      body: Stack(
        fit: StackFit.expand,
        children: [
          FadeTransition(
            opacity: open,
            child: const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [AppColors.primaryTint, Colors.white, AppColors.primaryTint], stops: [0, 0.5, 1]),
              ),
            ),
          ),
          FadeTransition(opacity: open, child: CustomPaint(painter: _Bubbles(_water))),
          // The door starts in the middle, where the launch screen has the mark, and rises to make room for the logo
          AnimatedBuilder(
            animation: open,
            builder: (_, child) => Transform.translate(offset: Offset(0, -up * open.value), child: child),
            child: Center(
              child: _Door(size: door, open: open, water: _water, progress: _slow && _error == null ? null : _intro, mark: _mark, art: _art),
            ),
          ),
          Positioned(
            left: 32,
            right: 32,
            top: size.height / 2 - up + door / 2 + size.height * 0.055,
            child: FadeTransition(
              opacity: words,
              child: SlideTransition(
                position: Tween(begin: const Offset(0, 0.3), end: Offset.zero).animate(words),
                child: Column(
                  children: [
                    ConstrainedBox(
                      constraints: BoxConstraints(maxHeight: 64, maxWidth: size.width * 0.62),
                      child: const Image(image: _logo, fit: BoxFit.contain, semanticLabel: Env.appName),
                    ),
                    const SizedBox(height: 14),
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 250),
                      child: Text(
                        tagline,
                        key: ValueKey(tagline),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: text.bodyLarge?.copyWith(color: AppColors.secondary, fontWeight: FontWeight.w600, height: 1.35),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          SafeArea(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(32, 0, 32, 28),
                child: _error != null
                    ? Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, textAlign: TextAlign.center, style: text.bodyLarge),
                          const SizedBox(height: 14),
                          SizedBox(width: 180, child: FilledButton(onPressed: _start, child: const Text('Try again'))),
                        ],
                      )
                    : FadeTransition(
                        opacity: foot,
                        child: const Wrap(
                          alignment: WrapAlignment.center,
                          spacing: 18,
                          runSpacing: 8,
                          children: [
                            _Step(Icons.local_shipping_rounded, 'Pickup'),
                            _Step(Icons.local_laundry_service_rounded, 'Clean'),
                            _Step(Icons.home_rounded, 'Delivery'),
                          ],
                        ),
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Step extends StatelessWidget {
  const _Step(this.icon, this.label);

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 18, color: AppColors.primary),
          const SizedBox(width: 6),
          Text(label, style: Theme.of(context).textTheme.branded.labelLarge?.copyWith(color: AppColors.textMuted, fontWeight: FontWeight.w600)),
        ],
      );
}

/// The machine's door: rim, ring that fills, handle, and behind the glass the mark, then the laundry and the water.
class _Door extends StatelessWidget {
  const _Door({required this.size, required this.open, required this.water, required this.progress, required this.mark, required this.art});

  final double size;
  final Animation<double> open;
  final Animation<double> water;

  /// Null while it isn't known how much longer it takes
  final Animation<double>? progress;
  final ImageProvider mark;
  final ImageProvider art;

  @override
  Widget build(BuildContext context) {
    final glass = size * 0.8;
    return SizedBox.square(
      dimension: size,
      child: Stack(
        alignment: Alignment.center,
        clipBehavior: Clip.none,
        children: [
          FadeTransition(
            opacity: open,
            child: Stack(
              alignment: Alignment.center,
              clipBehavior: Clip.none,
              children: [
                Positioned(
                  right: -size * 0.035,
                  child: Container(width: size * 0.09, height: size * 0.24, decoration: BoxDecoration(color: AppColors.secondary, borderRadius: BorderRadius.circular(size * 0.045))),
                ),
                Container(
                  width: size,
                  height: size,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                    boxShadow: [BoxShadow(color: AppColors.secondary.withValues(alpha: 0.18), blurRadius: 36, offset: const Offset(0, 16))],
                  ),
                ),
                SizedBox.square(
                  dimension: size * 0.9,
                  child: progress == null
                      ? CircularProgressIndicator(strokeWidth: size * 0.03, strokeCap: StrokeCap.round, color: AppColors.accent, backgroundColor: AppColors.primaryTint)
                      : AnimatedBuilder(
                          animation: progress!,
                          builder: (_, _) => CircularProgressIndicator(
                            value: Curves.easeInOut.transform(progress!.value),
                            strokeWidth: size * 0.03,
                            strokeCap: StrokeCap.round,
                            color: AppColors.accent,
                            backgroundColor: AppColors.primaryTint,
                            semanticsLabel: 'Opening ${Env.appName}',
                          ),
                        ),
                ),
                ClipOval(
                  child: SizedBox.square(
                    dimension: glass,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        // The lower part of the picture: the folded clothes
                        Image(image: art, fit: BoxFit.cover, alignment: const Alignment(0, 0.45), excludeFromSemantics: true, errorBuilder: (_, _, _) => const ColoredBox(color: AppColors.primaryTint)),
                        CustomPaint(painter: _Water(water, open)),
                        // Light on the glass
                        DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.center, colors: [Colors.white.withValues(alpha: 0.55), Colors.white.withValues(alpha: 0)]),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          FadeTransition(
            opacity: ReverseAnimation(CurvedAnimation(parent: open, curve: const Interval(0.1, 0.8))),
            child: Image(image: mark, width: 112, height: 112, excludeFromSemantics: true),
          ),
        ],
      ),
    );
  }
}

/// Water in the lower part of the glass
class _Water extends CustomPainter {
  _Water(this.t, this.rise) : super(repaint: Listenable.merge([t, rise]));

  final Animation<double> t;
  final Animation<double> rise;

  @override
  void paint(Canvas canvas, Size size) {
    void wave(double level, double shift, int way, Color color) {
      final p = Path()..moveTo(0, size.height);
      for (var x = 0.0; x <= size.width + 6; x += 6) {
        p.lineTo(x, size.height * (1 - (1 - level) * rise.value) + math.sin(x / size.width * math.pi * 2 + shift + way * t.value * 2 * math.pi) * size.height * 0.035);
      }
      p
        ..lineTo(size.width + 6, size.height)
        ..close();
      canvas.drawPath(p, Paint()..color = color);
    }

    wave(0.70, 0, 1, AppColors.sky.withValues(alpha: 0.35));
    wave(0.77, 2.1, -1, AppColors.primary.withValues(alpha: 0.45));
  }

  @override
  bool shouldRepaint(_Water old) => old.t != t || old.rise != rise;
}

/// Soap bubbles rising behind the door
class _Bubbles extends CustomPainter {
  _Bubbles(this.t) : super(repaint: t);

  final Animation<double> t;

  // Across, start height, radius
  static const _all = [(0.10, 0.92, 9.0), (0.20, 0.35, 5.0), (0.86, 0.80, 13.0), (0.93, 0.30, 7.0), (0.72, 0.10, 5.0), (0.32, 0.08, 10.0), (0.06, 0.60, 15.0), (0.95, 0.58, 5.0)];

  @override
  void paint(Canvas canvas, Size size) {
    for (final (i, (x, y, r)) in _all.indexed) {
      final c = Offset(size.width * x + math.sin(t.value * 2 * math.pi + i) * 5, size.height * y + math.cos(t.value * 2 * math.pi + i * 1.7) * 9);
      canvas
        ..drawCircle(c, r, Paint()..color = AppColors.sky.withValues(alpha: 0.12))
        ..drawCircle(c, r, Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.2
          ..color = AppColors.primary.withValues(alpha: 0.22))
        ..drawCircle(c.translate(-r * 0.35, -r * 0.35), r * 0.2, Paint()..color = Colors.white);
    }
  }

  @override
  bool shouldRepaint(_Bubbles old) => old.t != t;
}
