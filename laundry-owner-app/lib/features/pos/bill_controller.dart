import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/utils/format.dart';
import '../orders/order_data.dart';
import '../orders/order_logic.dart' show newRequestKey;
import '../shared/printing.dart';
import 'bill_math.dart';
import 'offline_bills.dart';

/// Prices, services, GST and round-off of a store
final posConfigProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, storeId) {
  reloadWhenBack(ref);
  return loadPosConfig(ref.watch(apiProvider), storeId);
});

Future<Map<String, dynamic>> loadPosConfig(Api api, String storeId) async => (await api.get('/admin/pos/config', query: {'locationId': storeId}, storeId: storeId)).map;

typedef PosCatalogue = ({List<Map<String, dynamic>> categories, List<Map<String, dynamic>> items});

/// The store's categories and items, in the catalogue's order. Fails when any of them can't be loaded: a missing
/// category at the counter would look like items that don't exist.
final posCatalogueProvider = FutureProvider.autoDispose.family<PosCatalogue, String>((ref, storeId) {
  reloadWhenBack(ref);
  return loadPosCatalogue(ref.watch(apiProvider), storeId);
});

Future<PosCatalogue> loadPosCatalogue(Api api, String storeId) async {
  final categories = (await api.get('/categories', storeId: storeId)).list;
  final lists = await Future.wait(categories.map((c) async {
    final d = (await api.get('/categories/${c['id']}/items', query: {'limit': 1000, 'locationId': storeId}, storeId: storeId)).map;
    return [for (final i in asList(d['items'])) {...i, 'categoryId': c['id'], 'categoryName': c['name']}];
  }));
  return (categories: [for (final (n, c) in categories.indexed) if (lists[n].isNotEmpty) c], items: lists.expand((l) => l).toList());
}

/// Bills on hold, and ones open on another screen
final heldBillsProvider = FutureProvider.autoDispose
    .family<List<Map<String, dynamic>>, String>((ref, storeId) async => (await ref.watch(apiProvider).get('/admin/pos/drafts', query: {'locationId': storeId}, storeId: storeId)).list);

/// The signed-in person's favourite items
class Favourites extends AsyncNotifier<Set<String>> {
  @override
  Future<Set<String>> build() async => {for (final f in (await ref.watch(apiProvider).get('/cart/favorites')).list) str(f['itemId'])};

  Future<void> toggle(String id) async {
    final was = state.value ?? const {};
    final on = !was.contains(id);
    state = AsyncData(on ? {...was, id} : ({...was}..remove(id)));
    try {
      on ? await ref.read(apiProvider).post('/cart/favorites', {'itemId': id}) : await ref.read(apiProvider).delete('/cart/favorites/$id');
    } catch (_) {
      state = AsyncData(was);
      rethrow;
    }
  }
}

final favouritesProvider = AsyncNotifierProvider.autoDispose<Favourites, Set<String>>(Favourites.new);

/// What a step of the bill came to: done, or what to tell
class PosFailure implements Exception {
  const PosFailure(this.message, {this.code});
  final String message;
  final String? code;
  @override
  String toString() => message;
}

/// The bill being made at the counter. It stays when the screen is left (and is kept on the server a moment after each
/// change), belongs to the store it was started in, and gets its order number with the first garment so that tags can
/// be printed before payment. One step that talks to the server runs at a time, so a double tap can't bill twice.
class BillController extends Notifier<Bill> {
  Timer? _timer;
  Future<void>? _keeping; // the quiet save on its way
  Object? _kept; // what the server has
  ({int no, Future<Draft> draft})? _reserving;
  ({int no, String signature, String key})? _try; // the last order sent
  List<({int no, String key})> _unsure = []; // tries without an answer: any of them may have been saved
  String? _opened; // the offline bill on screen (offline_bills.dart); it stays on the phone until this one is saved
  int _nextKey = 1;

  Api get _api => ref.read(apiProvider);

  @override
  Bill build() {
    ref.watch(sessionProvider.select((s) => s.user?.id)); // another person starts with an empty counter
    ref.onDispose(() => _timer?.cancel());
    _keeping = _kept = _reserving = _try = null;
    _unsure = [];
    _opened = null;
    return const Bill();
  }

  // ---- Changes ----
  void _set(Bill b) {
    final changed = b.content != state.content;
    state = b;
    if (changed) _keepSoon();
  }

  bool _editable() {
    if (state.closed) throw const PosFailure("This bill can't be changed here any more. Start a new bill.");
    return !state.locked;
  }

  void edit(Bill Function(Bill b) change) {
    if (_editable()) _set(change(state));
  }

  void add(String storeId, List<Garment> garments) {
    if (!_editable()) return;
    if (state.garments.length + garments.length > maxGarments) throw const PosFailure('A bill can have at most $maxGarments garments.');
    final b = state.saved != null ? _fresh() : state;
    _set(b.copyWith(
      storeId: () => b.isEmpty ? storeId : b.storeId,
      garments: [...b.garments, for (final g in garments) g.copyWith(key: _nextKey++, printedSeq: () => null)],
    ));
    _draft().ignore(); // asked for again when it failed before; the bill works without a number too
  }

  /// One more of the same, or one less (a garment whose tag isn't printed goes first)
  void more(Garment g) => add(state.storeId!, [g]);

  void less(String kind) {
    if (!_editable()) return;
    final alike = state.garments.where((g) => g.kind == kind).toList();
    if (alike.isEmpty) return;
    final gone = alike.lastWhere((g) => g.printedSeq == null, orElse: () => alike.last);
    _set(state.copyWith(garments: [for (final g in state.garments) if (g.key != gone.key) g]));
  }

  /// Change garments that are alike: all of them, or just one
  void updateKind(String kind, Garment Function(Garment g) change, {bool onlyOne = false}) => edit((b) {
        var done = false;
        return b.copyWith(garments: [
          for (final g in b.garments)
            if (g.kind == kind && !(onlyOne && done))
              () {
                done = true;
                return change(g);
              }()
            else
              g,
        ]);
      });

  Bill _fresh({Map<String, dynamic>? saved}) => Bill(no: state.no + 1, saved: saved, busy: state.busy);
  /// [done]: the server or the phone has the bill now; else one opened from the phone goes back there
  void _reset({Map<String, dynamic>? saved, bool done = true}) {
    if (_opened case final id?) {
      final bills = ref.read(offlineBillsProvider.notifier);
      done ? bills.remove(id) : bills.giveBack(id);
      _opened = null;
    }
    _timer?.cancel();
    _kept = null;
    state = _fresh(saved: saved);
  }

  void newBill() {
    if (state.busy.isEmpty) _reset(done: state.isEmpty);
  }

  void dismissNotice() => state = state.copyWith(notice: () => null);

  // ---- The reserved order number ----
  Future<Draft> _draft() {
    final b = state;
    if (b.draft != null) return Future.value(b.draft);
    if (_reserving case final r? when r.no == b.no) return r.draft;
    Future<Draft> ask() async {
      try {
        final d = Draft.of(asMap((await _api.post('/admin/pos/drafts', {'locationId': b.storeId}, b.storeId)).map['draft']));
        if (state.no != b.no) {
          _release(d, b.storeId); // saved or cleared meanwhile
          throw const PosFailure('The bill changed');
        }
        state = state.copyWith(draft: () => d);
        _keepSoon();
        return d;
      } finally {
        if (_reserving?.no == b.no) _reserving = null;
      }
    }

    final asked = ask();
    _reserving = (no: b.no, draft: asked);
    return asked;
  }

  /// Give a number back. Nothing depends on it: the server tidies up what is left.
  void _release(Draft d, String? storeId) =>
      _api.delete('/admin/pos/drafts/${d.id}', query: {'holder': d.holder}, storeId: storeId).then((_) => _heldChanged(), onError: (_) {});

  void _heldChanged() => ref.invalidate(heldBillsProvider);

  /// The server no longer has the draft: take a new number, and say so when tags were printed with the old one
  Future<Draft> _renew() async {
    final was = state.draft, tags = state.printed.isNotEmpty;
    state = state.copyWith(draft: () => null, printed: {}, garments: [for (final g in state.garments) g.copyWith(printedSeq: () => null)]);
    final d = await _draft();
    if (tags) {
      state = state.copyWith(notice: () => (message: 'Order number ${was?.orderNumber} was no longer free, so this bill is now #${d.orderNumber}. Print the tags again.', closed: false, orderId: null));
    }
    return d;
  }

  /// Note a bill that was saved or taken over on another screen; true when it was that
  bool _elsewhere(ApiException e) {
    if (e.code == 'DRAFT_TAKEN') {
      state = state.copyWith(notice: () => (message: e.message, closed: true, orderId: null));
    } else if (e.code == 'DRAFT_DONE') {
      final number = str(e.details['orderNumber']).isEmpty ? str(state.draft?.orderNumber) : str(e.details['orderNumber']);
      state = state.copyWith(notice: () => (message: 'This bill is already saved as order #$number.', closed: true, orderId: e.details['orderId'] as String?));
    } else {
      return false;
    }
    _heldChanged();
    return true;
  }

  // ---- Keeping the bill on the server while it is made ----
  void _keepSoon() {
    _timer?.cancel();
    if (state.draft == null || state.isEmpty || state.closed) return;
    _timer = Timer(const Duration(milliseconds: 1500), _keep);
  }

  Future<void> _keep() async {
    if (_keeping != null) await _keeping;
    final b = state;
    final d = b.draft;
    if (!ref.mounted || b.busy.isNotEmpty || d == null || b.isEmpty || b.closed || b.content == _kept) return;
    Future<void> put() async {
      try {
        await _api.put('/admin/pos/drafts/${d.id}', {'bill': draftBill(b), 'holder': d.holder}, b.storeId);
        _kept = b.content;
      } catch (e) {
        if (ref.mounted && state.draft?.id == d.id) _elsewhere(ApiException.from(e)); // the rest is said by hold, print and save
      }
    }

    await (_keeping = put());
    _keeping = null;
  }

  Future<void> _settle() async {
    _timer?.cancel();
    await _keeping?.timeout(const Duration(seconds: 4), onTimeout: () {});
  }

  // ---- Steps ----
  Future<T> _run<T>(String name, Future<T> Function() fn) async {
    if (state.busy.isNotEmpty) throw const PosFailure('One moment, the bill is being saved.');
    state = state.copyWith(busy: name);
    try {
      return await fn();
    } on PosFailure {
      rethrow;
    } catch (e) {
      final x = ApiException.from(e);
      if (ref.mounted && _elsewhere(x)) throw PosFailure(state.notice!.message, code: x.code);
      if (x.noAnswer && name == 'hold') throw const PosFailure('Putting a bill on hold needs internet. You can save the bill instead: it stays on this phone and is sent later.');
      if (x.noAnswer && name == 'tags') throw const PosFailure('Printing tags needs internet. Save the bill now and print the tags when it has been sent.');
      throw PosFailure(x.message, code: x.code);
    } finally {
      if (ref.mounted) {
        state = state.copyWith(busy: '');
        _keepSoon();
      }
    }
  }

  /// Run [fn] with the bill's draft; once more under a new number when the draft is lost
  Future<T> _withDraft<T>(Future<T> Function(Draft d) fn) async {
    final d = await _draft();
    try {
      return await fn(d);
    } catch (e) {
      if (ApiException.from(e).code != 'DRAFT_GONE') rethrow;
      return fn(await _renew());
    }
  }

  Future<String> _putOnHold() async {
    await _settle();
    return _withDraft((d) async {
      await _api.put('/admin/pos/drafts/${d.id}', {'bill': draftBill(state), 'hold': true, 'holder': d.holder}, state.storeId);
      return d.orderNumber;
    });
  }

  /// Put the bill aside; answers its number
  Future<String> hold() => _run('hold', () async {
        final number = await _putOnHold();
        _reset();
        _heldChanged();
        return number;
      });

  /// Throw the bill away (or leave one that was saved elsewhere)
  Future<void> discard() => _run('clear', () async {
        await _settle();
        if (state.draft case final d? when !state.closed) _release(d, state.storeId);
        _reset(done: state.notice?.orderId != null);
      });

  /// Open a held bill; one with garments on screen goes on hold first. Fails with DRAFT_OPEN when it is on another
  /// screen: ask, then [takeOver].
  Future<void> resume(String id, String storeId, {bool takeOver = false, Map<String, String?> pictures = const {}}) => _run('resume', () async {
        if (!state.isEmpty && !state.closed) {
          await _putOnHold();
          _reset();
        }
        try {
          final d = asMap((await _api.post('/admin/pos/drafts/$id/resume', {'takeOver': takeOver}, storeId)).map['draft']);
          if (_opened != null) _reset(done: false); // one that was closed
          final b = billFromDraft(d, pictures: pictures);
          _nextKey = b.garments.length + 1;
          state = b.copyWith(no: state.no + 1, storeId: () => storeId, busy: 'resume');
          _kept = state.content;
        } finally {
          _heldChanged();
        }
      });

  /// Tags of all garments, before payment; answers the page to print
  Future<String> printTags() => _run('tags', () async {
        await _settle();
        final size = ref.read(labelSizeProvider);
        return _withDraft((d) async {
          final b = state;
          final seqs = sequencesOf(b.garments, b.printed);
          final r = (await _api.post('/admin/pos/drafts/${d.id}/tags/print', {'bill': draftBill(b), 'holder': d.holder, if (size.isNotEmpty) 'size': size}, b.storeId)).map;
          if (state.no == b.no) {
            final numbers = {for (final (i, g) in b.garments.indexed) g.key: seqs[i]};
            state = state.copyWith(
              garments: [for (final g in state.garments) numbers.containsKey(g.key) ? g.copyWith(printedSeq: () => numbers[g.key]) : g],
              printed: {...state.printed, ...numbers.values, for (final n in (asMap(r['draft'])['printedTags'] as List? ?? const [])) toInt(n)},
            );
          }
          return str(r['url']);
        });
      });

  /// Take a bill of the phone back on screen, to change it and save it again. The server is told its first key too, so
  /// if that one did become an order, there is no second.
  Future<void> reopen(OfflineBill o, {Map<String, String?> pictures = const {}}) => _run('resume', () async {
        if (!state.isEmpty && !state.closed) throw const PosFailure('There is a bill on the New bill screen. Save it or put it on hold first.');
        await ref.read(offlineBillsProvider.notifier).opened(o.id);
        _reset(done: false);
        _opened = o.id;
        final has = o.draft.isNotEmpty && o.code != 'DRAFT_TAKEN';
        final b = billFromDraft({'bill': o.bill, if (has) ...o.draft}, pictures: pictures);
        _nextKey = b.garments.length + 1;
        state = b.copyWith(no: state.no + 1, storeId: () => o.storeId, busy: 'resume', draft: has ? null : () => null);
        _unsure = [for (final k in {...o.earlier, o.id}) (no: state.no, key: k)];
      });

  /// The offline bill shown as saved has been sent: show the order it became
  void sent(OfflineBill o) {
    if (state.saved?['offline'] == o.id) state = state.copyWith(saved: () => {...o.result, 'storeId': o.storeId, if (o.note.isNotEmpty) 'tagNote': o.note});
  }

  /// Save the order. Without an answer from the server it is saved on the phone and sent later under the same key, so
  /// it is never made twice, also when the answer was lost and the server did save it.
  Future<void> save(Map<String, dynamic> config) => _run('save', () async {
        final offline = ref.read(connectionProvider).offline;
        if (_reserving case final r? when !offline) await r.draft.then<void>((_) {}, onError: (_) {}).timeout(const Duration(seconds: 4), onTimeout: () {});
        offline ? _timer?.cancel() : await _settle();
        final b = state;
        final totals = billTotals(b, config);
        final body = orderPayload(b, totals);
        final signature = jsonEncode(body);
        if (_try?.signature != signature || _try?.no != b.no) _try = (no: b.no, signature: signature, key: newRequestKey());
        final key = _try!.key;
        // A changed bill is another order, unless the try before the change was saved after all: the server looks for it
        _unsure = [for (final u in _unsure) if (u.no == b.no) u];
        final earlier = [for (final u in _unsure) if (u.key != key) u.key];
        Future<void> keep() async {
          final bills = ref.read(offlineBillsProvider.notifier);
          final o = await bills.keep(b, instead: _opened, order: body, total: totals.total, key: key, earlier: earlier);
          _try = null;
          _reset(saved: {'offline': o.id});
          bills.send(); // the internet may be back already
        }

        if (offline) return keep();
        if (_opened case final id?) await ref.read(offlineBillsProvider.notifier).alsoAs(id, key);
        final ApiResult r;
        try {
          r = await _api.post('/admin/pos/create-order', {
            ...body,
            if (b.draft case final d?) ...{'draftId': d.id, 'draftHolder': d.holder},
            'idempotencyKey': key,
            if (earlier.isNotEmpty) 'earlierKeys': earlier,
          }, b.storeId).timeout(const Duration(seconds: 20), onTimeout: () => throw ApiException.unreachable());
        } catch (e) {
          final x = ApiException.from(e);
          if (x.noAnswer) return keep();
          if (x.code == 'DRAFT_GONE') {
            final d = await _renew();
            throw PosFailure('The order number was no longer free, so this bill is now #${d.orderNumber}. Press Save bill again.');
          }
          rethrow;
        }
        final number = str(asMap(r.map['booking'])['orderNumber']);
        final moved = b.draft != null && number != b.draft!.orderNumber; // an earlier try had saved it, under another number
        if (moved) _release(b.draft!, b.storeId);
        _try = null;
        _reset(saved: {
          ...r.map,
          'storeId': b.storeId,
          'tagsPrinted': !moved && b.garments.every((g) => g.printedSeq != null),
          if (moved && b.printed.isNotEmpty) 'tagNote': 'This bill was already saved as #$number. Take off the tags printed with #${b.draft!.orderNumber} and print them again.',
        });
        _heldChanged();
        ref.read(ordersVersionProvider.notifier).bump();
      });

  /// Tags of the order just saved; answers the page to print
  Future<String> printSavedTags() => _run('tags', () async {
        final s = state.saved!;
        final size = ref.read(labelSizeProvider);
        final r = (await _api.post('/admin/bookings/${asMap(s['booking'])['id']}/tags/print', {
          if (size.isNotEmpty) 'size': size,
          if (s['tagsPrinted'] == true) 'reason': 'Reprint from the counter',
        }, str(s['storeId'])))
            .map;
        if (state.saved != null) state = state.copyWith(saved: () => {...state.saved!, 'tagsPrinted': true}..remove('tagNote'));
        return str(r['url']);
      });
}

final billProvider = NotifierProvider<BillController, Bill>(BillController.new);

/// The store the counter works for: the open bill's own, else the one chosen in the app
final posStoreProvider = Provider<String?>((ref) => ref.watch(billProvider.select((b) => b.isEmpty ? null : b.storeId)) ?? ref.watch(storeScopeProvider));
