import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../core/config/env.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/kit.dart';

/// Top of the sign-in page: the logo, the shop with its washing machine turning, and an order on its way from pickup to
/// cleaning to delivery. Stands still when the phone asks for less motion.
class LoginHeader extends StatefulWidget {
  const LoginHeader({super.key});

  @override
  State<LoginHeader> createState() => _LoginHeaderState();
}

class _LoginHeaderState extends State<LoginHeader> with SingleTickerProviderStateMixin {
  late final _run = AnimationController(vsync: this, duration: const Duration(seconds: 8), value: .5);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _run
        ..stop()
        ..value = .5;
    } else if (!_run.isAnimating) {
      _run.repeat();
    }
  }

  @override
  void dispose() {
    _run.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => CustomPaint(
        painter: const _SkyPainter(),
        child: Padding(
          padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top + 10, bottom: 42),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: Column(children: [
                Row(children: [
                  const SizedBox(width: 24),
                  Expanded(
                    flex: 47,
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Image.asset('assets/images/logo_word.png', semanticLabel: Env.appName),
                      const SizedBox(height: 7),
                      SizedBox(width: double.infinity, child: FittedBox(fit: BoxFit.fitWidth, child: Text('Store Owner App', style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)))),
                    ]),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    flex: 49,
                    child: AspectRatio(
                      aspectRatio: 406 / 350,
                      child: Stack(fit: StackFit.expand, children: [
                        Image.asset('assets/images/shop.webp', fit: BoxFit.contain, excludeFromSemantics: true),
                        RepaintBoundary(child: CustomPaint(painter: _WashPainter(_run))),
                      ]),
                    ),
                  ),
                ]),
                const SizedBox(height: 4),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  child: Semantics(
                    label: 'Pickup, cleaning, delivery',
                    child: ExcludeSemantics(child: RepaintBoundary(child: AnimatedBuilder(animation: _run, builder: (_, _) => _Journey(_run.value)))),
                  ),
                ),
              ]),
            ),
          ),
        ),
      );
}

/// Pickup → Cleaning → Delivery, [t] from 0 to 1
class _Journey extends StatelessWidget {
  const _Journey(this.t);
  final double t;

  static const _steps = [('Pickup', Icons.inventory_2_rounded), ('Cleaning', Icons.local_laundry_service_rounded), ('Delivery', Icons.home_rounded)];

  double _part(double from, double to) => Curves.easeInOut.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

  @override
  Widget build(BuildContext context) {
    final way = (_part(.10, .36) + _part(.60, .86)) / 2; // 0 pickup, .5 cleaning, 1 delivery
    final step = t < .10 ? 0 : (t < .36 ? -1 : (t < .60 ? 1 : (t < .86 ? -1 : 2))); // -1: on the road
    final fade = t > .96 ? 1 - (t - .96) / .04 : 1.0; // then it begins again
    return LayoutBuilder(builder: (context, box) {
      final third = box.maxWidth / 3, length = third * 2;
      return SizedBox(
        height: 72,
        child: Stack(clipBehavior: Clip.none, children: [
          Positioned(left: third / 2, width: length, top: 27, height: 4, child: const DecoratedBox(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.all(Radius.circular(2))))),
          Positioned(
            left: third / 2,
            width: length * way,
            top: 27,
            height: 4,
            child: Opacity(opacity: fade, child: const DecoratedBox(decoration: BoxDecoration(color: AppColors.accent, borderRadius: BorderRadius.all(Radius.circular(2))))),
          ),
          for (final (i, (name, icon)) in _steps.indexed)
            Positioned(left: third * i, width: third, top: 8, child: _node(context, name, icon, now: step == i, done: way >= i / 2)),
          if (step == -1)
            Positioned(
              left: third / 2 + length * way - 17,
              top: 10 + math.sin(t * 90) * .8, // the road is not quite smooth
              child: Container(
                width: 34,
                height: 34,
                decoration: const BoxDecoration(color: AppColors.navy, shape: BoxShape.circle, boxShadow: [BoxShadow(color: Color(0x33062C5A), blurRadius: 8, offset: Offset(0, 3))]),
                child: Icon(t < .5 ? Icons.delivery_dining_rounded : Icons.local_shipping_rounded, size: 21, color: Colors.white),
              ),
            ),
        ]),
      );
    });
  }

  Widget _node(BuildContext context, String name, IconData icon, {required bool now, required bool done}) {
    final sign = Icon(name == 'Delivery' && now ? Icons.check_rounded : icon, size: 21, color: done ? Colors.white : AppColors.accent);
    return Column(children: [
      Transform.scale(
        scale: now ? 1.12 : 1,
        child: Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            color: done ? AppColors.accent : Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 3),
            boxShadow: const [BoxShadow(color: Color(0x22062C5A), blurRadius: 8, offset: Offset(0, 3))],
          ),
          child: name == 'Cleaning' && now ? Transform.rotate(angle: math.sin(t * 100) * .13, child: sign) : sign,
        ),
      ),
      const SizedBox(height: 4),
      Text(name, maxLines: 1, style: context.text.labelMedium?.copyWith(fontWeight: FontWeight.w700, color: now ? AppColors.accentDeep : AppColors.navy)),
    ]);
  }
}

/// The turning drum and soap bubbles, over the machine in the shop's picture (406 × 350)
class _WashPainter extends CustomPainter {
  _WashPainter(this.run) : super(repaint: run);
  final Animation<double> run;

  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 406, t = run.value;
    final drum = Offset(256 * k, 232 * k);
    final water = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 3.4 * k
      ..color = const Color(0xB3FFFFFF);
    for (var i = 0; i < 3; i++) {
      final turn = (t * 6 + i / 3) * 2 * math.pi;
      canvas.drawArc(Rect.fromCircle(center: drum, radius: (9 + i * 4) * k), turn, 1.25, false, water);
    }
    for (var i = 0; i < 6; i++) {
      final p = (t * 2 + i / 6) % 1; // up from the machine, growing and fading
      final at = Offset((250 + i * 9 + math.sin((p + i) * 6) * 7) * k, (205 - p * 195) * k);
      final a = (1 - p) * .75 * math.min(1, p * 8);
      canvas.drawCircle(at, (3 + (i % 3) * 1.6 + p * 4) * k, Paint()..color = Colors.white.withValues(alpha: a * .55));
      canvas.drawCircle(at, (3 + (i % 3) * 1.6 + p * 4) * k, Paint()..style = PaintingStyle.stroke..strokeWidth = 1.1 * k..color = AppColors.sky.withValues(alpha: a));
    }
  }

  @override
  bool shouldRepaint(_WashPainter old) => old.run != run;
}

/// Light blue to mint, with the logo's wave as the lower edge
class _SkyPainter extends CustomPainter {
  const _SkyPainter();

  @override
  void paint(Canvas canvas, Size s) {
    final wave = Path()
      ..moveTo(0, s.height - 34)
      ..cubicTo(s.width * .3, s.height + 14, s.width * .55, s.height - 52, s.width, s.height - 8);
    final sky = Path.from(wave)
      ..lineTo(s.width, 0)
      ..lineTo(0, 0)
      ..close();
    canvas.drawPath(sky.shift(const Offset(0, 5)), Paint()..color = const Color(0x3380D8FF)..maskFilter = const MaskFilter.blur(BlurStyle.normal, 9));
    canvas.drawPath(
      sky,
      Paint()
        ..shader = const LinearGradient(begin: Alignment.centerLeft, end: Alignment.bottomRight, colors: [Color(0xFFC6EFFF), Color(0xFFC9F5F6), Color(0xFFB9F6E3)]).createShader(Offset.zero & s),
    );
    canvas.drawPath(wave, Paint()..style = PaintingStyle.stroke..strokeWidth = 3.5..color = Colors.white);
  }

  @override
  bool shouldRepaint(_SkyPainter old) => false;
}
