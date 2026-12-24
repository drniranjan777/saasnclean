import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';
import '../alerts/new_orders.dart';
import 'order_card.dart';
import 'order_data.dart';
import 'order_logic.dart';

/// Orders in six tabs: New, Pickup, In progress, Ready, Out for delivery, Delivered (today). Older ones are in History.
class OrdersScreen extends ConsumerStatefulWidget {
  const OrdersScreen({super.key, this.stage});
  final String? stage;

  @override
  ConsumerState<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends ConsumerState<OrdersScreen> with SingleTickerProviderStateMixin {
  late final _tabs = TabController(length: Stage.values.length, vsync: this, initialIndex: _index(widget.stage));
  String _type = '', _search = '';

  /// Workshop staff begin where their work is
  int _index(String? key) =>
      (Stage.values.where((s) => s.key == key).firstOrNull ?? (ref.read(roleProvider) == 'workshop_staff' ? Stage.progress : Stage.fresh)).index;

  @override
  void didUpdateWidget(OrdersScreen old) {
    super.didUpdateWidget(old);
    if (widget.stage != null && widget.stage != old.stage) _tabs.animateTo(_index(widget.stage));
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  /// After a search, open the first stage that has a match
  Future<void> _find(String q) async {
    setState(() => _search = q);
    if (q.isEmpty) return;
    final filter = (type: _type, search: q);
    try {
      final all = await Future.wait([for (final s in Stage.values) ref.read(boardProvider((stage: s, filter: filter)).future)]);
      if (!mounted || _search != q || all[_tabs.index].total > 0) return;
      final at = all.indexWhere((r) => r.total > 0);
      if (at >= 0) _tabs.animateTo(at);
    } catch (_) {/* the list itself says it */}
  }

  @override
  Widget build(BuildContext context) {
    final filter = (type: _type, search: _search);
    final counts = ref.watch(stageCountsProvider((type: _type, search: _search, payment: '', method: '', from: '', to: ''))).value;
    final waiting = ref.watch(newOrdersProvider.select((n) => n.total));
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Orders'),
          Text(ref.watch(storeNameProvider), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ]),
        actions: [
          IconButton(tooltip: 'Find a garment by its tag', onPressed: () => context.push(Routes.tagLookup), icon: const Icon(Icons.qr_code_scanner_rounded)),
          IconButton(tooltip: 'Order history', onPressed: () => context.push(Routes.history), icon: const Icon(Icons.history_rounded)),
          const SizedBox(width: 6),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(170),
          child: Column(children: [
            Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 10), child: SearchBox(hint: 'Order number, name or phone', onChanged: _find)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Segmented<String>(value: _type, options: const {'': 'All', 'online': 'App orders', 'offline': 'Store orders'}, onChanged: (v) => setState(() => _type = v)),
            ),
            const SizedBox(height: 4),
            TabBar(controller: _tabs, isScrollable: true, tabAlignment: TabAlignment.start, labelPadding: const EdgeInsets.symmetric(horizontal: 12), tabs: [
              for (final s in Stage.values)
                Tab(
                  height: 48,
                  child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text(s.label),
                    if (counts?[s] case final n?) ...[
                      const SizedBox(width: 6),
                      _Count(n, hot: s == Stage.fresh && waiting > 0),
                    ],
                  ]),
                ),
            ]),
          ]),
        ),
      ),
      body: TabBarView(controller: _tabs, children: [for (final s in Stage.values) _StageList(stage: s, filter: filter)]),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.n, {required this.hot});
  final int n;
  final bool hot;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: hot ? AppColors.accentDeep : AppColors.slateTint, borderRadius: BorderRadius.circular(20)),
        child: Text('$n', style: context.text.labelSmall?.copyWith(fontWeight: FontWeight.w800, color: hot ? Colors.white : AppColors.slate)),
      );
}

class _StageList extends ConsumerStatefulWidget {
  const _StageList({required this.stage, required this.filter});
  final Stage stage;
  final BoardFilter filter;

  @override
  ConsumerState<_StageList> createState() => _StageListState();
}

class _StageListState extends ConsumerState<_StageList> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final p = boardProvider((stage: widget.stage, filter: widget.filter));
    final search = widget.filter.search;
    return AsyncBody(
      value: ref.watch(p),
      skeleton: const SkeletonList(height: 190),
      onRefresh: () async {
        ref.invalidate(orderCountsProvider);
        ref.read(newOrdersProvider.notifier).refresh();
        try {
          final _ = await ref.refresh(p.future);
        } catch (_) {/* shown by the list */}
      },
      data: (d) => PageList(
        key: PageStorageKey(widget.stage),
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 90),
        children: [
          if (d.rows.isEmpty)
            EmptyState(
              icon: search.isEmpty ? Icons.local_laundry_service_outlined : Icons.search_off_rounded,
              title: search.isEmpty ? widget.stage.empty : 'No ${widget.stage.label.toLowerCase()} orders match “$search”',
              message: search.isEmpty ? (widget.stage == Stage.delivered ? 'Older orders are in History.' : 'Orders appear here as soon as they reach this stage.') : 'Finished orders are in History.',
              action: search.isEmpty ? null : 'Search in History',
              onAction: () => context.push('${Routes.history}?status=all&q=${Uri.encodeQueryComponent(search)}'),
            ),
          for (final o in d.rows) OrderCard(o, key: ValueKey(o['id'])),
          if (d.total > d.rows.length)
            OutlinedButton(
              onPressed: () => context.push('${Routes.history}?status=${widget.stage.statuses.join(',')}'),
              child: Text('See all ${count(d.total)}'),
            ),
        ],
      ),
    );
  }
}
