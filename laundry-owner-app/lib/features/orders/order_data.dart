import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/session/store_scope.dart';
import '../../core/utils/format.dart';
import '../alerts/new_orders.dart';
import 'order_logic.dart';

/// Counts up whenever this app changes an order; lists on screen then load again without flashing.
class OrdersVersion extends Notifier<int> {
  @override
  int build() => 0;
  void bump() => state++;
}

final ordersVersionProvider = NotifierProvider<OrdersVersion, int>(OrdersVersion.new);

void ordersChanged(WidgetRef ref) {
  ref.read(ordersVersionProvider.notifier).bump();
  ref.read(newOrdersProvider.notifier).refresh();
}

/// Load again when an order changes, and every [every] while the app is in view
void _live(Ref ref, [Duration? every]) {
  ref.listen(ordersVersionProvider, (_, _) => ref.invalidateSelf());
  reloadWhenBack(ref);
  if (every == null) return;
  final t = Timer.periodic(every, (_) {
    final life = WidgetsBinding.instance.lifecycleState;
    if (life == null || life == AppLifecycleState.resumed) ref.invalidateSelf();
  });
  ref.onDispose(t.cancel);
}

typedef BoardFilter = ({String type, String search});

/// Open orders of one stage (the server gives up to 100), newest first
final boardProvider = FutureProvider.autoDispose.family<({List<Order> rows, int total}), ({Stage stage, BoardFilter filter})>((ref, a) async {
  ref.watch(storeScopeProvider);
  _live(ref, const Duration(seconds: 30));
  final api = ref.watch(apiProvider), today = istToday();
  Future<({List<Order> rows, int total})> list(Map<String, Object> more) async {
    final d = (await api.get('/bookings', query: {
      'status': a.stage.statuses.join(','), 'orderType': a.filter.type, 'search': a.filter.search, 'limit': 100, 'page': 1, ...more,
    })).map;
    return (rows: asList(d['bookings']), total: toInt(d['total']));
  }

  switch (a.stage) {
    case Stage.fresh:
      return list({'stage': 'new'}); // app orders only
    case Stage.delivered:
      return list({'finishedFrom': today, 'finishedTo': today});
    case Stage.progress when a.filter.type != 'online':
      // Store orders made before they began in In progress may still be waiting to start
      final both = await Future.wait([list({'status': 'confirmed', 'orderType': 'offline'}), list({})]);
      return (rows: [...both[0].rows, ...both[1].rows], total: both[0].total + both[1].total);
    default:
      return list({});
  }
});

typedef CountsFilter = ({String type, String search, String payment, String method, String from, String to});

/// The server's counts of orders for some filters: per status, and per stage
final orderCountsProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, CountsFilter>((ref, f) async {
  ref.watch(storeScopeProvider);
  _live(ref, const Duration(seconds: 30));
  return (await ref.watch(apiProvider).get('/admin/bookings/status-counts', query: {
    'orderType': f.type, 'search': f.search, 'paymentStatus': f.payment, 'paymentMethod': f.method, 'dateFrom': f.from, 'dateTo': f.to,
  })).map;
});

/// Orders per status
final statusCountsProvider = FutureProvider.autoDispose.family<Map<String, int>, CountsFilter>((ref, f) async {
  final d = await ref.watch(orderCountsProvider(f).future);
  return {for (final e in asMap(d['counts']).entries) e.key: toInt(e.value)};
});

/// Orders per tab of the board
final stageCountsProvider = FutureProvider.autoDispose.family<Map<Stage, int>, CountsFilter>((ref, f) async => stageCounts(await ref.watch(orderCountsProvider(f).future)));

final orderProvider = FutureProvider.autoDispose.family<Order, String>((ref, id) async {
  _live(ref);
  return fromDetail((await ref.watch(apiProvider).get('/bookings/$id')).map);
});

/// The delivery partners who can take an order now
final activePartnersProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  reloadWhenBack(ref);
  ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/delivery-boys')).list.where((d) => d['isActive'] == true).toList();
});

/// Name of the store an order is at
String storeOf(WidgetRef ref, Order o) {
  final name = str(asMap(o['location'])['name']);
  if (name.isNotEmpty) return name;
  return str((ref.watch(storesProvider).value ?? const []).where((l) => l['id'] == o['locationId']).firstOrNull?['name']);
}
