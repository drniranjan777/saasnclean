import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/config/env.dart';
import '../../../../core/router/app_router.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/utils/format.dart';
import '../../../../core/widgets/brand_widgets.dart';
import '../../../auth/application/session_controller.dart';
import '../../../location/data/location_repository.dart';
import '../../../../core/theme/brand_text.dart';

/// Top of the header gradient; also fills the status bar area above it.
const homeHeaderTop = AppColors.headerTop;

/// The top of Home in the client's colours: its mark and where we deliver, help and the account; the greeting beside fresh
/// clothes; and the search field floating on the edge.
class HomeHeader extends ConsumerWidget {
  const HomeHeader({super.key});

  static String _greeting(int hour) => hour < 12 ? 'Good morning' : (hour < 17 ? 'Good afternoon' : 'Good evening');

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final name = ref.watch(sessionProvider).user?.firstName ?? '';
    final greeting = _greeting(DateTime.now().hour);

    return Stack(
      children: [
        Container(
          margin: const EdgeInsets.only(bottom: 28),
          clipBehavior: Clip.antiAlias,
          decoration: const BoxDecoration(
            gradient: LinearGradient(colors: [homeHeaderTop, AppColors.primary, AppColors.blue], begin: Alignment.topLeft, end: Alignment.bottomRight),
            borderRadius: BorderRadius.vertical(bottom: Radius.circular(34)),
          ),
          child: Stack(
            children: [
              const Positioned.fill(child: CustomPaint(painter: _Bubbles())),
              const Positioned(right: 4, bottom: 34, child: _Clothes()),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 58),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        // The mark may have any colours, so it sits on white
                        Container(
                          width: 46,
                          height: 46,
                          padding: const EdgeInsets.all(6),
                          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(15)),
                          child: Image.asset('assets/images/logo_mark.png', fit: BoxFit.contain, semanticLabel: Env.appName),
                        ),
                        const SizedBox(width: 4),
                        const Expanded(child: _DeliveringTo()),
                        const SizedBox(width: 8),
                        IconButton(
                          tooltip: 'Help',
                          style: IconButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: 0.16), foregroundColor: Colors.white, fixedSize: const Size(44, 44)),
                          onPressed: () => context.push('/help'),
                          icon: const Icon(Icons.support_agent_rounded, size: 24),
                        ),
                        const SizedBox(width: 8),
                        const BrandAvatar(size: 44),
                      ],
                    ),
                    const SizedBox(height: 24),
                    FractionallySizedBox(
                      widthFactor: 0.64,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(name.isEmpty ? greeting : '$greeting,', maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(color: Colors.white.withValues(alpha: 0.92), fontWeight: FontWeight.w600)),
                          if (name.isNotEmpty)
                            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.headlineMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.25)),
                          const SizedBox(height: 4),
                          Text('What can we freshen up today?', style: text.bodyMedium?.copyWith(color: Colors.white.withValues(alpha: 0.92), height: 1.35)),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const Positioned(left: 16, right: 16, bottom: 0, child: _SearchField()),
      ],
    );
  }
}

/// A shirt and a dress beside the greeting
class _Clothes extends StatelessWidget {
  const _Clothes();

  @override
  Widget build(BuildContext context) {
    final w = (MediaQuery.sizeOf(context).width * 0.36).clamp(100.0, 160.0);
    Widget piece(String name, double size, double turn) => Transform.rotate(angle: turn, child: Image.asset('assets/garments/$name.webp', width: size, height: size, excludeFromSemantics: true));
    return SizedBox(
      width: w,
      height: w * 0.8,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(right: 0, top: 0, child: piece('tshirt', w * 0.62, 0.16)),
          Positioned(left: 0, bottom: 0, child: piece('shirt', w * 0.7, -0.12)),
        ],
      ),
    );
  }
}

/// "Delivering to / Hyderabad 500039 v"
class _DeliveringTo extends ConsumerWidget {
  const _DeliveringTo();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final area = ref.watch(serviceAreaProvider);
    final place = area == null ? 'Choose location' : usesAreas ? area.label : [area.city ?? area.area, area.pincode].whereType<String>().where((s) => s.isNotEmpty).join(' ');
    return Semantics(
      button: true,
      hint: 'Changes the location',
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(14),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => context.push(Routes.location),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Delivering to', maxLines: 1, overflow: TextOverflow.ellipsis, style: text.labelSmall?.copyWith(color: Colors.white.withValues(alpha: 0.9))),
                Row(
                  children: [
                    Flexible(child: Text(place, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                    const Icon(Icons.keyboard_arrow_down_rounded, color: Colors.white, size: 20),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Looks like a search field; opens the search screen.
class _SearchField extends StatelessWidget {
  const _SearchField();

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(20);
    return Semantics(
      button: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: radius,
          boxShadow: [BoxShadow(color: AppColors.secondary.withValues(alpha: 0.14), blurRadius: 20, offset: const Offset(0, 8))],
        ),
        child: Material(
          color: Colors.white,
          borderRadius: radius,
          child: InkWell(
            borderRadius: radius,
            onTap: () => context.push(Routes.search),
            child: SizedBox(
              height: 56,
              child: Row(
                children: [
                  const SizedBox(width: 16),
                  const Icon(Icons.search_rounded, color: AppColors.primary, size: 24),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Search shirts, sarees, curtains…',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.branded.bodyMedium?.copyWith(color: AppColors.textMuted),
                    ),
                  ),
                  const SizedBox(width: 16),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Soap bubbles behind the greeting.
class _Bubbles extends CustomPainter {
  const _Bubbles();

  @override
  void paint(Canvas canvas, Size size) {
    void bubble(double x, double y, double r, double alpha) =>
        canvas.drawCircle(Offset(size.width * x, size.height * y), r, Paint()..color = Colors.white.withValues(alpha: alpha));
    bubble(0.95, 0.42, 74, 0.06);
    bubble(0.78, 0.62, 30, 0.07);
    bubble(0.67, 0.44, 9, 0.12);
    bubble(0.88, 0.80, 13, 0.10);
    bubble(0.02, 0.98, 60, 0.05);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
