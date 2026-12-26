import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/api.dart';
import '../api/connection.dart';
import '../utils/format.dart';
import 'session.dart';

/// The stores the user may see (the owner: all; branch staff: theirs)
final storesProvider = FutureProvider<List<Map<String, dynamic>>>((ref) async {
  if (ref.watch(sessionProvider.select((s) => s.user?.id)) == null) return const [];
  reloadWhenBack(ref);
  return (await ref.watch(apiProvider).get('/admin/locations')).list;
});

/// The store the app shows: the owner picks one, or null for all stores; branch staff are fixed to their own.
/// Screens that list data watch this, so they load again when it changes.
class StoreScope extends Notifier<String?> {
  static const _key = storePickKey;

  @override
  String? build() {
    final user = ref.watch(sessionProvider.select((s) => s.user));
    String? id;
    if (user != null) id = user.bound ? user.location['id'] as String? : ref.read(prefsProvider).getString(_key);
    // Forget a remembered store that has since been deleted
    ref.listen(storesProvider, (_, next) {
      final list = next.value;
      if (user != null && user.isOwner && state != null && list != null && list.isNotEmpty && !list.any((l) => l['id'] == state)) pick(null);
    });
    ref.read(activeStoreProvider).id = id;
    return id;
  }

  void pick(String? id) {
    if (id == state) return;
    final prefs = ref.read(prefsProvider);
    id == null ? prefs.remove(_key) : prefs.setString(_key, id);
    ref.read(activeStoreProvider).id = id;
    state = id;
  }
}

final storeScopeProvider = NotifierProvider<StoreScope, String?>(StoreScope.new);

/// Name of the store shown ("All stores" when the owner sees them all)
final storeNameProvider = Provider<String>((ref) {
  final id = ref.watch(storeScopeProvider);
  final user = ref.watch(sessionProvider).user;
  if (id == null) return user?.bound == true ? 'My store' : 'All stores';
  final store = (ref.watch(storesProvider).value ?? const []).where((l) => l['id'] == id).firstOrNull;
  final name = str(store?['name'] ?? user?.location['name']);
  return name.isEmpty ? 'Store' : name;
});
