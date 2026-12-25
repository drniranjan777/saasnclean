import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/router/app_router.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/utils/format.dart';
import '../../../../core/widgets/ui_kit.dart';
import '../../../catalogue/data/catalogue_repository.dart';
import '../../../orders/data/orders_repository.dart';
import '../../../orders/presentation/orders_screen.dart';
import '../../../pickup/data/pickup_repository.dart';
import '../../../subscriptions/data/subscriptions_repository.dart';
import '../../../wallet/data/wallet_repository.dart';
import '../../../../core/theme/brand_text.dart';

const _side = EdgeInsets.symmetric(horizontal: 16);

/// Rounded square with an icon on its tint.
class TintIcon extends StatelessWidget {
  const TintIcon(this.icon, {super.key, this.color = AppColors.primary, this.tint = AppColors.primaryTint, this.size = 44});

  final IconData icon;
  final Color color;
  final Color tint;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(size * 0.3)),
        child: Icon(icon, color: color, size: size * 0.52),
      );
}

/// The newest order still in progress, with a progress line; opens the order. Nothing when there's none.
class LiveOrderCard extends ConsumerWidget {
  const LiveOrderCard({super.key});

  static IconData _icon(OrderStatus s) => switch (s) {
        OrderStatus.pending || OrderStatus.confirmed => Icons.receipt_long_rounded,
        OrderStatus.pickupScheduled => Icons.event_available_rounded,
        OrderStatus.outForPickup || OrderStatus.outForDelivery => Icons.local_shipping_rounded,
        OrderStatus.pickedUp => Icons.shopping_bag_rounded,
        OrderStatus.ready => Icons.checkroom_rounded,
        OrderStatus.readyForPickup => Icons.storefront_rounded,
        _ => Icons.local_laundry_service_rounded,
      };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final active = (ref.watch(recentOrdersProvider).value ?? const <Order>[]).where((o) => o.status.isActive).toList();
    if (active.isEmpty) return const SizedBox.shrink();
    final order = active.first;
    final text = Theme.of(context).textTheme.branded;
    final steps = order.steps;
    final current = order.stepIndex;
    final next = OrderCard.nextStep(order);
    Future<void> open(String route) async {
      await context.push(route);
      ref.invalidate(recentOrdersProvider);
    }

    return Padding(
      padding: _side.copyWith(bottom: 16),
      child: AppCard(
        padding: EdgeInsets.zero,
        onTap: () => open('/orders/${order.id}'),
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      // How far the order is
                      SizedBox.square(
                        dimension: 52,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            Positioned.fill(
                              child: CircularProgressIndicator(
                                value: (current + 1) / steps.length,
                                strokeWidth: 4.5,
                                strokeCap: StrokeCap.round,
                                color: AppColors.primary,
                                backgroundColor: AppColors.primaryTint,
                              ),
                            ),
                            Icon(_icon(steps[current]), color: AppColors.primary, size: 24),
                          ],
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              order.status == OrderStatus.pending ? order.status.label : steps[current].step,
                              style: text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.secondary),
                            ),
                            Text('Order #${order.orderNumber}', style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                        decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(20)),
                        child: Text('Track', style: text.labelLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Semantics(
                    label: 'Step ${current + 1} of ${steps.length}',
                    child: Row(
                      children: [
                        for (var i = 0; i < steps.length; i++)
                          Expanded(
                            child: Container(
                              height: 6,
                              margin: EdgeInsets.only(right: i == steps.length - 1 ? 0 : 4),
                              decoration: BoxDecoration(
                                color: i < current ? AppColors.primary : (i == current ? AppColors.accent : AppColors.border),
                                borderRadius: BorderRadius.circular(3),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (next != null) ...[
                    const SizedBox(height: 10),
                    Text(next, style: text.bodySmall?.copyWith(color: AppColors.text, fontWeight: FontWeight.w600)),
                  ],
                ],
              ),
            ),
            if (active.length > 1) ...[
              const Divider(height: 1),
              InkWell(
                onTap: () => context.go(Routes.orders),
                child: Container(
                  constraints: const BoxConstraints(minHeight: 44),
                  alignment: Alignment.center,
                  child: Text('See all my orders', style: text.labelLarge?.copyWith(color: AppColors.primary, fontWeight: FontWeight.w700)),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The main call to action: Schedule Pickup. While the admin has it switched off (or it can't be loaded), a banner that
/// opens the price list takes its place.
class HomeHero extends ConsumerWidget {
  const HomeHero({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final config = ref.watch(pickupConfigProvider(null));
    final value = config.value;
    return Padding(
      padding: _side,
      child: value == null && config.isLoading
          ? Container(height: 190, decoration: BoxDecoration(color: AppColors.accentTint, borderRadius: BorderRadius.circular(26)))
          : (value != null && value.available ? _PickupHero(charges: value.charges) : const _FreshBanner()),
    );
  }
}

class _PickupHero extends StatelessWidget {
  const _PickupHero({required this.charges});

  final PickupCharges charges;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    // Only when the rule is that simple; the pickup screen explains the rest
    final perk = charges.isFree
        ? 'Free pickup & delivery'
        : (charges.freeAbove > 0 && (charges.minItemsFree ?? 0) == 0 ? 'Free pickup & delivery from ${rupees(charges.freeAbove)}' : null);
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        gradient: const LinearGradient(colors: [AppColors.accentFrom, AppColors.accentTo], begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.circular(26),
        boxShadow: [BoxShadow(color: AppColors.accentDeep.withValues(alpha: 0.28), blurRadius: 20, offset: const Offset(0, 10))],
      ),
      child: Stack(
        children: [
          Positioned(right: -46, top: -46, child: _disc(190, 0.10)),
          Positioned(left: -30, bottom: -60, child: _disc(130, 0.07)),
          Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Schedule a pickup', style: text.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.2)),
                          const SizedBox(height: 6),
                          Text('Big load? Pick a time and we collect it from your door.', style: text.bodyMedium?.copyWith(color: Colors.white, height: 1.35)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    SizedBox(
                      width: 112,
                      height: 100,
                      child: Stack(
                        alignment: Alignment.center,
                        clipBehavior: Clip.none,
                        children: [
                          _disc(100, 0.18),
                          Image.asset('assets/garments/bedsheet.webp', width: 116, height: 116, excludeFromSemantics: true),
                        ],
                      ),
                    ),
                  ],
                ),
                if (perk != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(20)),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.check_circle_rounded, color: Colors.white, size: 17),
                        const SizedBox(width: 6),
                        Flexible(child: Text(perk, style: text.labelMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AppColors.accentText, minimumSize: const Size.fromHeight(50)),
                  onPressed: () => context.push('/pickup'),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.local_shipping_rounded, size: 22),
                      SizedBox(width: 10),
                      Flexible(child: Text('Book Pickup', maxLines: 1, overflow: TextOverflow.ellipsis)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  static Widget _disc(double size, double alpha) =>
      Container(width: size, height: size, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: alpha)));
}

class _FreshBanner extends ConsumerWidget {
  const _FreshBanner();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final first = ref.watch(categoriesProvider).value?.firstOrNull;
    return Material(
      color: AppColors.primaryTint,
      borderRadius: BorderRadius.circular(26),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: first == null ? null : () => context.push('/category/${first.id}'),
        child: Stack(
          children: [
            Positioned.fill(
              child: Align(
                alignment: Alignment.centerRight,
                child: FractionallySizedBox(
                  widthFactor: 0.52,
                  heightFactor: 1,
                  child: ShaderMask(
                    shaderCallback: (r) => const LinearGradient(colors: [Colors.transparent, Colors.white], stops: [0, 0.2]).createShader(r),
                    blendMode: BlendMode.dstIn,
                    child: Image.asset('assets/images/art_home_banner.webp', fit: BoxFit.cover, alignment: Alignment.centerRight, excludeFromSemantics: true),
                  ),
                ),
              ),
            ),
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 156),
              child: FractionallySizedBox(
                widthFactor: 0.54,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 18, 0, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Fresh clothes, better care', style: text.titleLarge?.copyWith(color: AppColors.secondary, fontWeight: FontWeight.w800, height: 1.15)),
                      const SizedBox(height: 6),
                      Text('Add your clothes and choose a pickup time at checkout.', style: text.bodySmall?.copyWith(color: AppColors.text)),
                      if (first != null) ...[
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Flexible(child: Text('Start here', style: text.labelLarge?.copyWith(color: AppColors.accentText, fontWeight: FontWeight.w800))),
                            const SizedBox(width: 4),
                            const Icon(Icons.arrow_forward_rounded, size: 18, color: AppColors.accentText),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Wallet balance (with "+" to add money) and membership, side by side.
class WalletMemberStrip extends ConsumerWidget {
  const WalletMemberStrip({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final balance = ref.watch(walletBalanceProvider).value;
    final member = ref.watch(mySubscriptionProvider);
    Future<void> open(String route) async {
      await context.push(route);
      refreshWallet(ref);
      ref.invalidate(mySubscriptionProvider);
    }

    return Padding(
      padding: _side,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: _MiniCard(
                icon: const TintIcon(Icons.account_balance_wallet_rounded, size: 40),
                label: 'Wallet',
                value: balance == null ? '${currencySymbol.trim()} —' : rupees(balance),
                onTap: () => open('/wallet'),
                trailing: IconButton(
                  tooltip: 'Add money',
                  style: IconButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white, fixedSize: const Size(36, 36), minimumSize: const Size(36, 36), tapTargetSize: MaterialTapTargetSize.padded),
                  onPressed: () => open('/wallet/add'),
                  icon: const Icon(Icons.add_rounded, size: 20),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _MiniCard(
                icon: const TintIcon(Icons.workspace_premium_rounded, size: 40, color: AppColors.accentText, tint: AppColors.accentTint),
                label: 'Membership',
                value: member.value?.planName ?? 'See plans',
                onTap: () => open('/subscriptions'),
                trailing: const SizedBox(width: 40, height: 48, child: Icon(Icons.chevron_right_rounded, color: AppColors.textMuted)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MiniCard extends StatelessWidget {
  const _MiniCard({required this.icon, required this.label, required this.value, required this.onTap, required this.trailing});

  final Widget icon;
  final String label;
  final String value;
  final VoidCallback onTap;
  final Widget trailing;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    return AppCard(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(12, 8, 6, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [icon, trailing]),
          const SizedBox(height: 8),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
          Text(value, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.secondary)),
        ],
      ),
    );
  }
}

/// The last finished order that can be ordered again; opens it, where Reorder is.
class OrderAgainCard extends ConsumerWidget {
  const OrderAgainCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(recentOrdersProvider).value ?? const <Order>[];
    final order = orders.where((o) => o.status.isCompleted && o.reorderable.isNotEmpty).firstOrNull;
    if (order == null) return const SizedBox.shrink();
    final text = Theme.of(context).textTheme.branded;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SectionHeader('Order again', padding: EdgeInsets.fromLTRB(16, 26, 16, 12)),
        Padding(
          padding: _side,
          child: AppCard(
            padding: const EdgeInsets.all(14),
            onTap: () => context.push('/orders/${order.id}'),
            child: Row(
              children: [
                const TintIcon(Icons.replay_rounded, color: AppColors.success, tint: AppColors.successTint),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        order.reorderable.map((l) => '${l.name} × ${l.quantity}').join(', '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [if (order.createdAt != null) shortDate(order.createdAt), rupees(order.total)].join(' · '),
                        style: text.bodySmall?.copyWith(color: AppColors.textMuted),
                      ),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Book → collect → clean → deliver.
class HowItWorks extends StatelessWidget {
  const HowItWorks({super.key});

  static const _steps = [
    (Icons.event_available_rounded, 'Book a time', AppColors.primary, AppColors.primaryTint),
    (Icons.local_shipping_rounded, 'We collect', AppColors.accentText, AppColors.accentTint),
    (Icons.local_laundry_service_rounded, 'We clean & iron', AppColors.skyDeep, AppColors.skyTint),
    (Icons.home_rounded, 'Back to you', AppColors.success, AppColors.successTint),
  ];

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SectionHeader('How it works', padding: EdgeInsets.fromLTRB(16, 28, 16, 12)),
        Padding(
          padding: _side,
          child: AppCard(
            padding: const EdgeInsets.fromLTRB(6, 16, 6, 14),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (i, s) in _steps.indexed)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 3),
                      child: Column(
                        children: [
                          TintIcon(s.$1, color: s.$3, tint: s.$4, size: 46),
                          const SizedBox(height: 8),
                          Text('${i + 1}', style: text.labelSmall?.copyWith(color: AppColors.textMuted, fontWeight: FontWeight.w700)),
                          Text(s.$2, textAlign: TextAlign.center, style: text.labelMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.25)),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
