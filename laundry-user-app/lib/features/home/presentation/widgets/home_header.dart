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

/// Blue header: logo, help and avatar; the greeting; where we deliver; and the search field floating on its edge.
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
            gradient: LinearGradient(colors: [homeHeaderTop, AppColors.primary, AppColors.blue], begin: Alignment.topCenter, end: Alignment.bottomCenter),
            borderRadius: BorderRadius.vertical(bottom: Radius.circular(28)),
          ),
          child: Stack(
            children: [
              const Positioned.fill(child: CustomPaint(painter: _Bubbles())),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 48),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        // The logo has blue letters, so it sits on white
                        Expanded(
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: Container(
                              height: 52,
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                              child: Image.asset('assets/images/logo_wordmark.png', fit: BoxFit.contain, semanticLabel: Env.appName),
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        IconButton(
                          tooltip: 'Help',
                          style: IconButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: 0.16), foregroundColor: Colors.white, fixedSize: const Size(44, 44)),
                          onPressed: () => context.push('/help'),
                          icon: const Icon(Icons.support_agent_rounded, size: 24),
                        ),
                        const SizedBox(width: 10),
                        const BrandAvatar(size: 44),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Text(
                      name.isEmpty ? greeting : '$greeting, $name',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: text.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.2),
                    ),
                    const SizedBox(height: 4),
                    Text('What can we freshen up today?', style: text.bodyMedium?.copyWith(color: Colors.white.withValues(alpha: 0.88))),
                    const SizedBox(height: 16),
                    const _DeliveringTo(),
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

/// "Delivering to Bangalore 560034 · Change"
class _DeliveringTo extends ConsumerWidget {
  const _DeliveringTo();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final area = ref.watch(serviceAreaProvider);
    final place = area == null ? 'Choose location' : usesAreas ? area.label : [area.city ?? area.area, area.pincode].whereType<String>().where((s) => s.isNotEmpty).join(' ');
    return Material(
      color: Colors.white.withValues(alpha: 0.14),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: Colors.white.withValues(alpha: 0.2))),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push(Routes.location),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 9, 14, 9),
          child: Row(
            children: [
              const Icon(Icons.location_on_rounded, color: Colors.white, size: 24),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Delivering to', style: text.labelSmall?.copyWith(color: Colors.white.withValues(alpha: 0.85))),
                    Text(place, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text(area == null ? 'Set' : 'Change', style: text.labelLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
              const Icon(Icons.keyboard_arrow_down_rounded, color: Colors.white, size: 20),
            ],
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
    final radius = BorderRadius.circular(16);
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
