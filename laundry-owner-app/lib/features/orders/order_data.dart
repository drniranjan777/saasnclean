import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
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
  final d = (await ref.watch(apiProvider).get('/bookings', query: {
    'status': a.stage.statuses.join(','), 'orderType': a.filter.type, 'search': a.filter.search, 'limit': 100, 'page': 1,
  })).map;
  return (rows: asList(d['bookings']), total: toInt(d['total']));
});

/// Orders per status for some filters
final statusCountsProvider = FutureProvider.autoDispose.family<Map<String, int>, ({String type, String search, String payment, String method, String from, String to})>((ref, f) async {
  ref.watch(storeScopeProvider);
  _live(ref, const Duration(seconds: 30));
  final d = (await ref.watch(apiProvider).get('/admin/bookings/status-counts', query: {
    'orderType': f.type, 'search': f.search, 'paymentStatus': f.payment, 'paymentMethod': f.method, 'dateFrom': f.from, 'dateTo': f.to,
  })).map;
  return {for (final e in asMap(d['counts']).entries) e.key: toInt(e.value)};
});

final orderProvider = FutureProvider.autoDispose.family<Order, String>((ref, id) async {
  _live(ref);
  return fromDetail((await ref.watch(apiProvider).get('/bookings/$id')).map);
});

/// The delivery partners who can take an order now
final activePartnersProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/delivery-boys')).list.where((d) => d['isActive'] == true).toList();
});

/// Name of the store an order is at
String storeOf(WidgetRef ref, Order o) {
  final name = str(asMap(o['location'])['name']);
  if (name.isNotEmpty) return name;
  return str((ref.watch(storesProvider).value ?? const []).where((l) => l['id'] == o['locationId']).firstOrNull?['name']);
}
