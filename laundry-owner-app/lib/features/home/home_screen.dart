import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/session/subscription.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/kit.dart';
import '../alerts/new_orders.dart';
import '../orders/order_card.dart';
import '../orders/order_data.dart';
import '../orders/order_logic.dart';
import '../reports/report_charts.dart';
import '../shell/store_switch.dart';
import '../subscription/subscription_screen.dart';

FutureProvider<Map<String, dynamic>> _figures(String path) => FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
      ref.watch(storeScopeProvider);
      ref.watch(ordersVersionProvider);
      reloadWhenBack(ref);
      return (await ref.watch(apiProvider).get(path)).map;
    });

final _summaryProvider = _figures('/admin/bookings/summary');
final _dashboardProvider = _figures('/admin/dashboard');
final _counterProvider = _figures('/admin/pos/stats');

/// The day at a glance: what needs doing now first, then how the business is going.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  static const _counts = (type: '', search: '', payment: '', method: '', from: '', to: '');

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final money = can(role, Cap.dashboard);
    final waiting = ref.watch(newOrdersProvider);
    final counts = ref.watch(stageCountsProvider(_counts));
    final n = counts.value;

    Future<void> refresh() async {
      ref.read(newOrdersProvider.notifier).refresh();
      ref.invalidate(orderCountsProvider);
      if (money) {
        ref.invalidate(_dashboardProvider);
        ref.invalidate(_counterProvider);
      }
      try {
        final _ = await ref.refresh(_summaryProvider.future);
      } catch (_) {/* the figures say it */}
    }

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: refresh,
        edgeOffset: 120,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            const _Hero(),
            Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 18, 16, 100),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
                    if (SubscriptionWarning.shows(ref.watch(subscriptionProvider), owner: role == 'admin')) SubscriptionWarning(onRenew: () => context.push(Routes.subscription)),
                    if (waiting.total > 0) ...[
                      SectionTitle(
                        waiting.total == 1 ? '1 new order' : '${waiting.total} new orders',
                        action: waiting.total > 2 ? 'See all' : null,
                        onAction: () => context.go('${Routes.orders}?stage=new'),
                      ),
                      for (final o in waiting.orders.take(2)) OrderCard(o, key: ValueKey(o['id'])),
                    ],
                    _Shortcuts(role),
                    const SectionTitle('Work in the shop'),
                    if (counts.hasError && n == null)
                      Banner2(ApiException.from(counts.error!).message, tone: Tone.red, action: 'Try again', onAction: refresh)
                    else
                      for (final row in const [
                        [
                          (Stage.fresh, Icons.inbox_rounded, Tone.orange),
                          (Stage.pickup, Icons.two_wheeler_rounded, Tone.violet),
                          (Stage.progress, Icons.local_laundry_service_rounded, Tone.blue),
                        ],
                        [(Stage.ready, Icons.check_circle_rounded, Tone.green), (Stage.out, Icons.local_shipping_rounded, Tone.sky)],
                      ])
                      IntrinsicHeight(
                        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
                          for (final (s, icon, tone) in row)
                            Expanded(child: _StageTile(label: s.label, icon: icon, tone: tone, n: n?[s], onTap: () => context.go('${Routes.orders}?stage=${s.key}'))),
                        ]),
                      ),
                    if (money) const _Business(),
                  ]),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

String _greeting() {
  final h = int.parse(istNowTime().substring(0, 2));
  return h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');
}

class _Hero extends ConsumerWidget {
  const _Hero();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(sessionProvider).user;
    final v = ref.watch(_summaryProvider);
    final s = v.value;
    final today = asMap(s?['today']);
    final t = context.text;
    final switches = ref.watch(canSwitchStoreProvider);
    final first = str(user?.name).trim().split(' ').first;
    final diff = toInt(today['total']) - toInt(s?['yesterday'] is Map ? asMap(s?['yesterday'])['total'] : s?['yesterday']);

    Widget figure(String label, Object? value) => Expanded(
          child: Column(children: [
            Text(s == null ? '–' : count(value), style: t.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text(label, textAlign: TextAlign.center, style: t.bodySmall?.copyWith(color: Colors.white.withValues(alpha: .88), fontSize: 11.5, fontWeight: FontWeight.w600)),
          ]),
        );

    return Container(
      decoration: const BoxDecoration(gradient: AppColors.heroGradient, borderRadius: BorderRadius.vertical(bottom: Radius.circular(30))),
      clipBehavior: Clip.antiAlias,
      child: Stack(children: [
        // Soap bubbles
        for (final (right, top, size) in const [(-46.0, -30.0, 170.0), (92.0, 96.0, 44.0), (30.0, 150.0, 74.0), (190.0, -14.0, 60.0)])
          Positioned(right: right, top: top, child: Container(width: size, height: size, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .07), border: Border.all(color: Colors.white.withValues(alpha: .10))))),
        SafeArea(
          bottom: false,
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 22),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [
                    Container(
                      width: 46,
                      height: 46,
                      padding: const EdgeInsets.all(8),
                      decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                      child: Image.asset('assets/images/logo_mark.png', excludeFromSemantics: true),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${_greeting()}${first.isEmpty ? '' : ','}', style: t.bodySmall?.copyWith(color: Colors.white.withValues(alpha: .88), fontWeight: FontWeight.w600)),
                        if (first.isNotEmpty) Text(first, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                      ]),
                    ),
                    if (can(user?.role, Cap.ordersView))
                      IconButton(
                        tooltip: 'Find a garment by its tag',
                        style: IconButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: .16), foregroundColor: Colors.white, minimumSize: const Size(46, 46)),
                        onPressed: () => context.push(Routes.tagLookup),
                        icon: const Icon(Icons.qr_code_scanner_rounded),
                      ),
                  ]),
                  const SizedBox(height: 14),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Material(
                      color: Colors.white.withValues(alpha: .16),
                      borderRadius: BorderRadius.circular(30),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(30),
                        onTap: switches ? () => pickStore(context) : null,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(12, 9, 12, 9),
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            const Icon(Icons.storefront_rounded, size: 17, color: Colors.white),
                            const SizedBox(width: 7),
                            Flexible(child: Text(ref.watch(storeNameProvider), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.labelLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                            if (switches) const Icon(Icons.expand_more_rounded, size: 20, color: Colors.white),
                          ]),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text(s == null ? '–' : count(today['total']), textScaler: TextScaler.noScaling, style: t.displayLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 52, height: 1)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 5),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(toInt(today['total']) == 1 ? 'order today' : 'orders today', style: t.titleSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                          Text(
                            v.hasError && s == null
                                ? "Couldn't load. Pull down to try again."
                                : (s == null ? 'Loading…' : (diff == 0 ? 'Same as yesterday' : '${diff.abs()} ${diff > 0 ? 'more' : 'fewer'} than yesterday')),
                            style: t.bodySmall?.copyWith(color: Colors.white.withValues(alpha: .88)),
                          ),
                        ]),
                      ),
                    ),
                  ]),
                  const SizedBox(height: 18),
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 13, horizontal: 6),
                    decoration: BoxDecoration(color: Colors.white.withValues(alpha: .13), borderRadius: BorderRadius.circular(18)),
                    child: Row(children: [
                      figure('From the app', today['online']),
                      Container(width: 1, height: 34, color: Colors.white24),
                      figure('At the store', today['offline']),
                      Container(width: 1, height: 34, color: Colors.white24),
                      figure('Finished today', s?['completedToday']),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

class _StageTile extends StatelessWidget {
  const _StageTile({required this.label, required this.icon, required this.tone, required this.n, required this.onTap});
  final String label;
  final IconData icon;
  final Tone tone;
  final int? n;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => AppCard(
        padding: const EdgeInsets.fromLTRB(12, 14, 8, 14),
        onTap: onTap,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconTile(icon, tone: tone, size: 38),
          const SizedBox(height: 12),
          Text(n == null ? '–' : count(n), style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, height: 1.1)),
          const SizedBox(height: 2),
          Text(label, maxLines: 2, style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
        ]),
      );
}

class _Shortcuts extends StatelessWidget {
  const _Shortcuts(this.role);
  final String? role;

  @override
  Widget build(BuildContext context) {
    final all = [
      if (can(role, Cap.ordersCreate)) ('New bill', Icons.add_shopping_cart_rounded, Tone.accent, Routes.pos),
      if (can(role, Cap.schedulePickup)) ('Pickup', Icons.local_shipping_rounded, Tone.blue, Routes.schedulePickup),
      ('Receiving', Icons.inventory_2_rounded, Tone.sky, Routes.receiving),
      if (!can(role, Cap.ordersCreate)) ('Find tag', Icons.qr_code_scanner_rounded, Tone.orange, Routes.tagLookup),
      if (can(role, Cap.reports)) ('Reports', Icons.insights_rounded, Tone.violet, Routes.reports) else ('History', Icons.history_rounded, Tone.violet, Routes.history),
    ];
    return AppCard(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (final (label, icon, tone, route) in all)
          Expanded(
            child: Semantics(
              button: true,
              label: label,
              excludeSemantics: true,
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => route == Routes.receiving ? context.go(route) : context.push(route),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(children: [
                    IconTile(icon, tone: tone, size: 50),
                    const SizedBox(height: 7),
                    Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.labelMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy)),
                  ]),
                ),
              ),
            ),
          ),
      ]),
    );
  }
}

/// Money and totals, for owners and managers. Every figure opens the orders it counts.
class _Business extends ConsumerWidget {
  const _Business();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final v = ref.watch(_dashboardProvider);
    final counter = ref.watch(_counterProvider).value;
    final d = v.value;
    if (d == null) {
      return v.hasError
          ? Banner2(ApiException.from(v.error!).message, tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(_dashboardProvider))
          : const SizedBox(height: 200, child: Center(child: CircularProgressIndicator()));
    }
    void orders(String query) => context.push('${Routes.history}?$query');
    final by = asMap(counter?['paymentBreakdown']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
      ReportChart({
        'title': 'Orders this week',
        'kind': 'stacked',
        'format': 'count',
        'series': const [{'key': 'online', 'label': 'App'}, {'key': 'offline', 'label': 'Store'}],
        'data': [for (final w in asList(d['week'])) {...w, 'bucket': w['date']}],
      }),
      SectionTitle('Business', action: can(role, Cap.reports) ? 'Reports' : null, onAction: () => context.push(Routes.reports)),
      TileGrid(children: [
        StatTile(label: 'Revenue', value: rupeesShort(d['revenue']), icon: Icons.currency_rupee_rounded, tone: Tone.green, onTap: () => orders('status=all&payment=paid')),
        StatTile(label: 'All orders', value: count(d['orders']), icon: Icons.receipt_long_rounded, tone: Tone.blue, onTap: () => orders('status=all')),
        StatTile(label: 'Customers', value: count(d['users']), icon: Icons.people_rounded, tone: Tone.violet, onTap: () => context.go(Routes.customers)),
        StatTile(label: 'Delivery partners', value: count(d['drivers']), icon: Icons.delivery_dining_rounded, tone: Tone.orange, onTap: () => context.push(Routes.partners)),
      ]),
      if (counter != null)
        SectionCard(title: 'Store counter', icon: Icons.point_of_sale_rounded, children: [
          _Line('Bills today', count(counter['todayOfflineOrders']), () => orders('status=all&type=offline&date=${istToday()}')),
          _Line('Money from the counter', rupees(counter['offlineRevenue']), () => orders('status=all&type=offline&payment=paid')),
          _Line('Waiting for payment', count(counter['pendingPayments']), () => orders('status=all&type=offline&payment=pending'), hot: toInt(counter['pendingPayments']) > 0),
          _Line('Cash bills', count(by['cash']), () => orders('status=all&type=offline&method=cod')),
          _Line('UPI bills', count(by['upi']), () => orders('status=all&type=offline&method=upi')),
          _Line('Card bills', count(by['card']), () => orders('status=all&type=offline&method=card'), last: true),
        ]),
    ]);
  }
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value, this.onTap, {this.hot = false, this.last = false});
  final String label, value;
  final VoidCallback onTap;
  final bool hot, last;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: last ? null : const BoxDecoration(border: Border(bottom: BorderSide(color: AppColors.border))),
          child: Row(children: [
            Expanded(child: Text(label, style: context.text.bodyMedium?.copyWith(color: AppColors.slate))),
            Text(value, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: hot ? AppColors.accentDeep : AppColors.navy)),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right_rounded, size: 20, color: AppColors.faint),
          ]),
        ),
      );
}
