import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/api/offline_cache.dart';
import '../../core/config/env.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../orders/order_data.dart';
import 'bill_controller.dart';
import 'bill_math.dart';

/// waiting: not sent yet; refused: the server said no, someone has to look at it; open: taken back to the New bill
/// screen; sent: it is an order now.
enum OfflineState { waiting, refused, open, sent }

/// A bill saved on this phone. It belongs to the server, store and person it was made with.
class OfflineBill {
  const OfflineBill(this.json);
  final Map<String, dynamic> json;

  String get id => str(json['id']); // also the key that keeps the server from saving it twice
  int get no => toInt(json['no']); // "Phone bill 7"
  String get server => str(json['server']);
  String get company => str(json['company']);
  String get userId => str(json['userId']);
  String get userName => str(json['userName']);
  String get storeId => str(json['storeId']);
  String get madeAt => str(json['madeAt']);
  Map<String, dynamic> get order => asMap(json['order']); // body of create-order
  Map<String, dynamic> get bill => asMap(json['bill']); // as a draft keeps it, to open it again
  List<String> get earlier => [for (final k in json['earlier'] as List? ?? const []) str(k)];
  Map<String, dynamic> get draft => asMap(json['draft']); // the reserved number, when there was one: id, orderNumber, holder, printedTags
  int get total => toInt(json['total']); // paise
  int get count => (order['garments'] as List? ?? const []).length;
  OfflineState get state => OfflineState.values.asNameMap()[json['state']] ?? OfflineState.waiting;
  String get problem => str(json['problem']); // why it isn't sent
  String get code => str(json['code']);
  String get note => str(json['note']); // what to know about the order it became
  Map<String, dynamic> get result => asMap(json['result']); // that order, as create-order answered
  String get title => 'Phone bill $no';

  OfflineBill copyWith(Map<String, dynamic> change) => OfflineBill({...json, ...change});
}

/// Bills made without internet. Each is written to the phone before the counter is told that it is saved, and goes to
/// the server, oldest first, as soon as that answers. The server knows each by its key: sending one again after a lost
/// answer gives the first order back, never a second one. A bill only leaves the phone when the server has it or a
/// person deletes it.
class OfflineBills extends Notifier<List<OfflineBill>> {
  static const _key = 'owner_offline_bills', _noKey = 'owner_offline_bill_no';
  static const every = Duration(seconds: 15);
  static const _keepSent = Duration(days: 7);

  Timer? _timer;
  Future<void>? _round;
  String? _sending; // the bill on its way right now
  final _readyAt = <String, DateTime>{};

  @override
  List<OfflineBill> build() {
    ref.onDispose(() => _timer?.cancel());
    ref.listen(sessionProvider.select((s) => s.user?.id), (_, id) {
      _readyAt.clear();
      _store([for (final b in state) b.state == OfflineState.open ? b.copyWith(const {'state': 'refused'}) : b]); // the counter was emptied
      if (id != null) start();
    });
    ref.listen(connectionProvider, (was, now) {
      if (now.back != was?.back) {
        ref.read(ordersVersionProvider.notifier).bump();
        start();
      }
      _watch();
    });
    return _read();
  }

  List<OfflineBill> _read() {
    try {
      final old = DateTime.now().subtract(_keepSent);
      return [
        for (final m in asList(jsonDecode(ref.read(prefsProvider).getString(_key) ?? '[]')))
          if (OfflineBill(m) case final b)
            // The app was closed while it was open on the New bill screen: it is still here
            if (b.state == OfflineState.open) b.copyWith(const {'state': 'refused'})
            else if (b.state != OfflineState.sent || (parseDate(b.json['sentAt'])?.isAfter(old) ?? false)) b,
      ];
    } catch (_) {
      return const [];
    }
  }

  /// False when the phone could not write it
  Future<bool> _store(List<OfflineBill> all) async {
    state = all;
    _watch();
    try {
      return await ref.read(prefsProvider).setString(_key, jsonEncode([for (final b in all) b.json]));
    } catch (_) {
      return false;
    }
  }

  Future<bool> _change(String id, Map<String, dynamic> change) => _store([for (final b in state) b.id == id ? b.copyWith(change) : b]);

  OfflineBill? find(String id) => state.where((b) => b.id == id).firstOrNull;

  /// Made by the person signed in now, for this server: only those are sent
  bool mine(OfflineBill b) => b.server == Server.apiBaseUrl && b.userId == ref.read(sessionProvider).user?.id;
  bool get _anyWaiting => state.any((b) => b.state == OfflineState.waiting && mine(b));

  // ---- Keeping ----
  /// Writes the bill to the phone, in place of [instead] when it was opened from there. Throws when that fails: then
  /// it isn't saved.
  Future<OfflineBill> keep(Bill b, {String? instead, required Map<String, dynamic> order, required int total, required String key, required List<String> earlier}) async {
    final prefs = ref.read(prefsProvider), user = ref.read(sessionProvider).user;
    final no = (prefs.getInt(_noKey) ?? 0) + 1;
    final d = b.draft;
    final bill = OfflineBill({
      'id': key, 'no': no, 'state': 'waiting', 'madeAt': DateTime.now().toUtc().toIso8601String(), //
      'server': Server.apiBaseUrl, 'company': Server.name, 'userId': user?.id, 'userName': user?.name, 'storeId': b.storeId,
      'order': order, 'bill': draftBill(b), 'total': total, 'earlier': earlier,
      if (d != null) 'draft': {'id': d.id, 'orderNumber': d.orderNumber, 'holder': d.holder, 'printedTags': b.printed.toList()},
    });
    final before = state;
    if (!await _store([for (final x in before) if (x.id != key && x.id != instead) x, bill])) {
      await _store([for (final x in state) if (x.id != key) x, for (final x in before) if (x.id == instead) x]);
      throw const PosFailure("The bill couldn't be saved on this phone. Free some space on the phone and press Save bill again.");
    }
    await prefs.setInt(_noKey, no);
    return bill;
  }

  void _free(String id) {
    if (_sending == id) throw const PosFailure('This bill is being sent right now. One moment.');
  }

  /// Taken back to the New bill screen; it stays on the phone until it is saved again
  Future<void> opened(String id) {
    _free(id);
    return _change(id, const {'state': 'open'});
  }

  /// The opened bill is about to be sent under another key. Known here first: should the app stop before the answer, the
  /// old copy still finds that order instead of making a second one.
  Future<void> alsoAs(String id, String key) async {
    final b = find(id);
    if (b != null && b.id != key && !b.earlier.contains(key)) await _change(id, {'earlier': [...b.earlier, key]});
  }

  /// The bill opened from here was put away without saving it
  Future<void> giveBack(String id) => _change(id, const {'state': 'refused', 'problem': 'You opened this bill and did not save it.', 'code': ''});

  Future<void> remove(String id) {
    _free(id);
    return _store([for (final b in state) if (b.id != id) b]);
  }

  Future<void> clearSent() => _store([for (final b in state) if (b.state != OfflineState.sent) b]);

  /// "Try again" on one the server refused
  Future<void> retry(String id) async {
    _free(id);
    await _change(id, const {'state': 'waiting', 'problem': '', 'code': ''});
    await send();
  }

  // ---- Sending ----
  /// Someone is signed in, or the server answers again
  void start() {
    send();
    _getReady();
  }

  /// While something waits or the server doesn't answer: try every few seconds
  void _watch() {
    final needed = ref.read(sessionProvider).signedIn && (_anyWaiting || ref.read(connectionProvider).offline);
    if (!needed) {
      _timer?.cancel();
      _timer = null;
    } else {
      _timer ??= Timer.periodic(every, (_) => _anyWaiting ? send() : _knock());
    }
  }

  Future<void> _knock() async {
    try {
      await ref.read(apiProvider).get('/admin/me');
    } catch (_) {/* still offline */}
  }

  /// Send what waits. One round at a time; a bill added during it is sent in it.
  Future<void> send() => _round ??= _sendAll().whenComplete(() => _round = null);

  Future<void> _sendAll() async {
    await Future<void>.value(); // never in the middle of a build
    final tried = <String>{};
    while (ref.mounted) {
      final b = state.where((b) => b.state == OfflineState.waiting && !tried.contains(b.id) && mine(b)).firstOrNull;
      if (b == null) break;
      tried.add(b.id);
      _sending = b.id;
      try {
        if (!await _sendOne(b)) break;
      } finally {
        _sending = null;
      }
    }
    if (ref.mounted) _watch();
  }

  /// False: no use going on now (no answer, or signed out)
  Future<bool> _sendOne(OfflineBill b, {bool draft = true}) async {
    final notes = <String>[];
    final due = str(b.order['expectedDeliveryDate']), today = istToday();
    final late = due.isNotEmpty && due.compareTo(today) < 0; // the server takes no date before today
    if (late) notes.add('It was to be ready by ${formatDate(due)}. That day had passed, so the order says today.');
    final withDraft = draft && b.draft.isNotEmpty;
    if (!withDraft && (b.draft['printedTags'] as List? ?? const []).isNotEmpty) {
      notes.add('The number #${b.draft['orderNumber']} was no longer free. Take off the tags printed with it and print them again.');
    }
    final ApiResult r;
    try {
      r = await ref.read(apiProvider).post('/admin/pos/create-order', {
        ...b.order,
        if (late) 'expectedDeliveryDate': today,
        if (withDraft) ...{'draftId': b.draft['id'], 'draftHolder': b.draft['holder']},
        'idempotencyKey': b.id,
        if (b.earlier.isNotEmpty) 'earlierKeys': b.earlier,
      }, b.storeId);
    } catch (e) {
      if (!ref.mounted) return false;
      final x = ApiException.from(e);
      if (x.code == 'DRAFT_GONE' && withDraft) return _sendOne(b, draft: false);
      if (x.code == 'DRAFT_DONE') {
        await _sent(b, {
          'booking': {'id': x.details['orderId'], 'orderNumber': x.details['orderNumber'], 'total': fromPaise(b.total)},
        }, ['It was already saved as order #${x.details['orderNumber']}. Check the clothes and the amount of that order.']);
        return true;
      }
      if (x.noAnswer || x.status == 401 || x.status == 402) return false;
      final later = (x.status ?? 0) == 0 || x.status == 408 || x.status == 429 || (x.status ?? 0) >= 500; // not this bill's fault
      await _change(b.id, {'state': later ? 'waiting' : 'refused', 'problem': x.message, 'code': x.code ?? ''});
      return x.status != 429;
    }
    if (!ref.mounted) return false;
    final order = asMap(r.map['booking']);
    if (str(order['id']).isEmpty) return false; // not our server's answer
    final total = toPaise(order['total']);
    if (total != b.total) notes.add('The order is ${rupees(order['total'], exact: true)}; the phone showed ${rupees(fromPaise(b.total), exact: true)}. The store\'s tax or rounding was changed meanwhile.');
    await _sent(b, r.map, notes);
    return true;
  }

  Future<void> _sent(OfflineBill b, Map<String, dynamic> answer, List<String> notes) async {
    final o = asMap(answer['booking']);
    final printed = (b.draft['printedTags'] as List? ?? const []).length;
    await _change(b.id, {
      'state': 'sent', 'sentAt': DateTime.now().toUtc().toIso8601String(), 'problem': '', 'note': notes.join(' '), //
      'result': {
        'booking': {
          for (final k in const ['id', 'orderNumber', 'total', 'paymentStatus', 'paymentMethodDetail', 'customerName', 'estimatedDeliveryDate', 'dueTime']) k: o[k],
        },
        'invoiceId': answer['invoiceId'],
        'garments': [for (final g in asList(answer['garments'])) {'id': g['id']}],
        'tagsPrinted': printed >= b.count && o['orderNumber'] == b.draft['orderNumber'],
      },
      'order': {'garments': b.order['garments'], 'customerName': b.order['customerName'], 'customerPhone': b.order['customerPhone']}, 'bill': null,
    });
    ref.read(ordersVersionProvider.notifier).bump();
    ref.invalidate(heldBillsProvider);
  }

  // ---- Before the internet goes ----
  /// Loads the price list of the stores this person bills for, so that New bill opens offline too
  Future<void> _getReady() async {
    if (ref.read(offlineCacheProvider) == null) return;
    await Future<void>.value();
    if (!ref.mounted || !can(ref.read(roleProvider), Cap.ordersCreate)) return;
    final api = ref.read(apiProvider), user = ref.read(sessionProvider).user?.id;
    try {
      final picked = ref.read(storeScopeProvider);
      final all = await ref.read(storesProvider.future);
      final ids = picked != null ? [picked] : [for (final l in all) if (l['isActive'] != false) str(l['id'])].take(10);
      for (final id in ids) {
        if (!ref.mounted || ref.read(sessionProvider).user?.id != user || ref.read(connectionProvider).offline) return;
        if (_readyAt[id] case final at? when DateTime.now().difference(at) < const Duration(hours: 1)) continue;
        await loadPosConfig(api, id);
        await loadPosCatalogue(api, id);
        _readyAt[id] = DateTime.now();
      }
      await api.get('/cart/favorites');
    } catch (_) {/* the next start or reconnection tries again */}
  }
}

final offlineBillsProvider = NotifierProvider<OfflineBills, List<OfflineBill>>(OfflineBills.new);

/// What the signed-in person has on this phone: bills waiting, and ones that need a look
final offlineCountsProvider = Provider<({int waiting, int refused})>((ref) {
  ref.watch(sessionProvider.select((s) => s.user?.id));
  final all = ref.watch(offlineBillsProvider), mine = ref.read(offlineBillsProvider.notifier).mine;
  int of(OfflineState s) => all.where((b) => b.state == s && mine(b)).length;
  return (waiting: of(OfflineState.waiting), refused: of(OfflineState.refused));
});
