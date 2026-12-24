import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';

class NewOrders {
  const NewOrders({this.orders = const [], this.total = 0, this.arrived, this.sound = true});
  final List<Map<String, dynamic>> orders; // app orders the store hasn't accepted yet, newest first
  final int total;
  final Map<String, dynamic>? arrived; // one that just came in: shown as a banner
  final bool sound;

  NewOrders copyWith({List<Map<String, dynamic>>? orders, int? total, Map<String, dynamic>? arrived, bool? sound}) =>
      NewOrders(orders: orders ?? this.orders, total: total ?? this.total, arrived: arrived, sound: sound ?? this.sound);
}

/// New app orders waiting to be accepted: asked for every 30 s while the app is open, with a chime and a banner when one
/// comes in. Only for roles that accept orders. (With the app closed there is no alert: that needs push messages.)
class NewOrdersController extends Notifier<NewOrders> {
  static const _soundKey = 'owner_new_order_sound';
  Set<String>? _known; // null until the first answer, which never rings
  int _load = 0;

  @override
  NewOrders build() {
    final role = ref.watch(roleProvider);
    ref.watch(storeScopeProvider);
    _known = null;
    _load++;
    final sound = ref.read(prefsProvider).getBool(_soundKey) ?? true;
    if (!can(role, Cap.ordersAccept)) return NewOrders(sound: sound);
    final timer = Timer.periodic(const Duration(seconds: 30), (_) {
      final life = WidgetsBinding.instance.lifecycleState;
      if (life == null || life == AppLifecycleState.resumed) refresh();
    });
    ref.onDispose(timer.cancel);
    Future.microtask(refresh);
    return NewOrders(sound: sound);
  }

  Future<void> refresh() async {
    if (!can(ref.read(roleProvider), Cap.ordersAccept)) return;
    final load = ++_load;
    try {
      final res = await ref.read(apiProvider).get('/bookings', query: {'stage': 'new', 'limit': 20, 'page': 1});
      if (load != _load || !ref.mounted) return;
      final rows = asList(res.map['bookings']);
      final known = _known;
      final fresh = known == null ? null : rows.where((o) => !known.contains(o['id'])).firstOrNull;
      _known = {...?known, for (final o in rows) str(o['id'])};
      state = state.copyWith(orders: rows, total: toInt(res.map['total']), arrived: fresh);
      if (fresh != null && state.sound) _ring();
    } catch (_) {/* the next round tries again */}
  }

  Future<void> _ring() async {
    try {
      final player = AudioPlayer();
      await player.play(AssetSource('sounds/new_order.wav'));
      player.onPlayerComplete.first.then((_) => player.dispose());
    } catch (_) {/* no sound on this device: the banner still shows */}
  }

  void setSound(bool on) {
    ref.read(prefsProvider).setBool(_soundKey, on);
    state = state.copyWith(sound: on);
    if (on) _ring();
  }
}

final newOrdersProvider = NotifierProvider<NewOrdersController, NewOrders>(NewOrdersController.new);
