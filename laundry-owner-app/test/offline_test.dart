import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/app.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/api/connection.dart';
import 'package:laundry_owner/core/api/offline_cache.dart';
import 'package:laundry_owner/core/api/token_storage.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:laundry_owner/features/pos/bill_controller.dart';
import 'package:laundry_owner/features/pos/bill_math.dart';
import 'package:laundry_owner/features/pos/offline_bills.dart';
import 'package:laundry_owner/features/pos/offline_bills_screen.dart';
import 'package:laundry_owner/features/pos/pos_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Keeps orders by key as the real server does (pos.controller createOfflineOrder)
class _Server implements Api {
  bool down = false;
  int loseAnswers = 0; // orders that are saved while the answer gets lost
  ApiException? refuse;
  bool gone = false; // the reserved number
  Completer<void>? hold;
  final orders = <String, Map<String, dynamic>>{};
  final asked = <Map<String, dynamic>>[];
  final stores = <String?>[];

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    if (down) throw ApiException.unreachable();
    if (path != '/admin/pos/create-order') return ApiResult({'draft': {'id': 'd1', 'orderNumber': '0012', 'holder': 'h'}}, '');
    final b = asMap(jsonDecode(jsonEncode(body)));
    asked.add(b);
    stores.add(storeId);
    if (hold case final h?) await h.future;
    if (refuse case final r?) throw r;
    if (gone && b['draftId'] != null) throw ApiException('gone', status: 409, code: 'DRAFT_GONE');
    final before = [for (final k in b['earlierKeys'] as List? ?? const []) ?orders[k]].firstOrNull;
    if (!orders.containsKey(b['idempotencyKey']) && before != null) {
      throw ApiException('Already saved', status: 409, code: 'DRAFT_DONE', details: {'orderId': before['id'], 'orderNumber': before['orderNumber']});
    }
    final n = orders.length + 1;
    final o = orders.putIfAbsent(str(b['idempotencyKey']), () => {'id': 'o$n', 'orderNumber': b['draftId'] == null ? '010$n' : '0012', 'total': 40.0 * (b['garments'] as List).length, 'paymentStatus': 'paid', 'paymentMethodDetail': 'Cash', 'customerName': b['customerName']});
    if (loseAnswers-- > 0) throw ApiException.unreachable();
    return ApiResult({'booking': o, 'invoiceId': 'v$n', 'garments': [for (final _ in b['garments'] as List) {'id': 'g'}]}, '');
  }

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async {
    if (down) throw ApiException.unreachable();
    return ApiResult(switch (path) {
      '/admin/pos/config' => {'services': [{'id': 'v1', 'name': 'Wash', 'isDefault': true, 'prices': const {}}]},
      '/categories' => [{'id': 'c1', 'name': 'Garment'}],
      '/categories/c1/items' => {'items': [{'id': 'i1', 'name': 'Shirt', 'price': '40.00'}]},
      '/admin/me' => const <String, dynamic>{},
      _ => const [],
    }, '');
  }

  @override
  Future<ApiResult> put(String path, [Object? body, String? storeId]) async => down ? throw ApiException.unreachable() : ApiResult(const {}, '');
  @override
  Future<ApiResult> delete(String path, {Object? body, Map<String, dynamic>? query, String? storeId}) async => down ? throw ApiException.unreachable() : ApiResult(const {}, '');
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

Map<String, Object> _user(String id) => {'owner_user': jsonEncode({'id': id, 'name': 'Asha', 'role': 'admin'}), 'owner_store_id': 's1'};

/// The app, started with what the phone has kept
Future<ProviderContainer> _start(_Server api, {bool fresh = true, String user = 'u1'}) async {
  if (fresh) SharedPreferences.setMockInitialValues(_user(user));
  final prefs = await SharedPreferences.getInstance();
  final c = ProviderContainer(retry: (_, _) => null, overrides: [prefsProvider.overrideWithValue(prefs), apiProvider.overrideWithValue(api)]);
  addTearDown(c.dispose);
  return c;
}

Future<void> _bill(ProviderContainer c, {int garments = 1, (String, String)? ready}) async {
  final bill = c.read(billProvider.notifier);
  bill.add('s1', [for (var i = 0; i < garments; i++) const Garment(itemId: 'i1', name: 'Shirt', price: 40)]);
  bill.edit((b) => b.copyWith(name: 'Meera', phone: '9820045610', ready: ready == null ? null : () => ready));
  await Future<void>.delayed(Duration.zero);
  await bill.save(const {});
}

List<OfflineBill> _kept(ProviderContainer c) => c.read(offlineBillsProvider);
OfflineBills _bills(ProviderContainer c) => c.read(offlineBillsProvider.notifier);
Future<void> _settle() => Future<void>.delayed(const Duration(milliseconds: 20));

void main() {
  group('bills without internet', () {
    test('are kept, survive closing the app, and are sent once each, oldest first', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      await _bill(c);
      await _bill(c, garments: 2);
      await _settle();
      expect([for (final b in _kept(c)) (b.title, b.state, b.total)], [('Phone bill 1', OfflineState.waiting, 4000), ('Phone bill 2', OfflineState.waiting, 8000)]);
      expect(c.read(billProvider).isEmpty, isTrue); // the counter is free for the next customer
      c.dispose();

      final d = await _start(api, fresh: false);
      expect(_kept(d), hasLength(2));
      api.down = false;
      await Future.wait([_bills(d).send(), _bills(d).send()]);
      expect([for (final o in api.asked) (o['garments'] as List).length], [1, 2]);
      expect(api.stores, ['s1', 's1']);
      expect(api.orders, hasLength(2));
      expect([for (final b in _kept(d)) b.state], everyElement(OfflineState.sent));
      await _bills(d).send();
      expect(api.asked, hasLength(2));
    });

    test('a lost answer: the server has it, sending again gives the same order', () async {
      final api = _Server()..loseAnswers = 2;
      final c = await _start(api);
      await _bill(c); // saved there; the phone doesn't know
      await _settle();
      expect(_kept(c).single.state, OfflineState.waiting);
      await _bills(c).send();
      await _bills(c).send();
      expect(api.asked.length, greaterThan(2));
      expect({for (final o in api.asked) o['idempotencyKey']}, hasLength(1));
      expect(api.orders, hasLength(1));
      expect(asMap(_kept(c).single.result['booking'])['id'], 'o1');
      expect(c.read(billProvider).saved?['offline'], _kept(c).single.id);
      c.read(billProvider.notifier).sent(_kept(c).single);
      expect(asMap(c.read(billProvider).saved!['booking'])['orderNumber'], '0012'); // ready to print
    });

    test('opened and changed after a lost answer: no second order', () async {
      final api = _Server()..loseAnswers = 1;
      final c = await _start(api);
      final gate = api.hold = Completer<void>();
      final first = _bill(c);
      await _settle();
      api.hold = null;
      api.down = true;
      gate.complete();
      await first;
      await _settle();
      final old = _kept(c).single;
      await c.read(billProvider.notifier).reopen(old);
      expect((c.read(billProvider).garments.length, c.read(billProvider).name, _kept(c).single.state), (1, 'Meera', OfflineState.open));
      c.read(billProvider.notifier).more(c.read(billProvider).garments.first);
      await c.read(billProvider.notifier).save(const {});
      expect(_kept(c).single.id, isNot(old.id)); // in place of the old one
      expect(_kept(c).single.earlier, contains(old.id));
      api.down = false;
      await _bills(c).send();
      expect(api.orders, hasLength(1));
      expect(_kept(c).single.state, OfflineState.sent);
      expect(_kept(c).single.note, contains('already saved as order #0012'));
    });

    test('opened, then the app is closed: it is still on the phone, and knows a try made meanwhile', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      await _bill(c);
      await _settle();
      await c.read(billProvider.notifier).reopen(_kept(c).single);
      c.read(billProvider.notifier).more(c.read(billProvider).garments.first);
      c.read(connectionProvider.notifier).heard(true);
      api
        ..down = false
        ..hold = Completer<void>();
      c.read(billProvider.notifier).save(const {}).ignore();
      await _settle();
      final sentAs = api.asked.last['idempotencyKey'];
      api.hold!.complete(); // the server saves it, and the app is gone
      c.dispose();
      await _settle();
      api.hold = null;
      final d = await _start(api, fresh: false);
      expect(_kept(d).single.state, OfflineState.refused);
      expect(_kept(d).single.earlier, contains(sentAs));
      await _bills(d).retry(_kept(d).single.id);
      expect(api.orders, hasLength(1));
    });

    test('put away without saving, it goes back to the phone; deleting is only by hand', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      await _bill(c);
      await _settle();
      final id = _kept(c).single.id;
      await c.read(billProvider.notifier).reopen(_kept(c).single);
      await c.read(billProvider.notifier).discard();
      expect((_kept(c).single.id, _kept(c).single.state), (id, OfflineState.refused));
      await _bills(c).remove(id);
      expect(_kept(c), isEmpty);
    });

    test('refused by the server: it stays with the reason, the others go on', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      await _bill(c);
      await _settle();
      api
        ..down = false
        ..refuse = ApiException('Choose an active store location for this bill', status: 422);
      await _bills(c).send();
      expect(_kept(c).single.state, OfflineState.refused);
      expect(_kept(c).single.problem, contains('active store'));
      await _bills(c).send();
      expect(api.asked, hasLength(1)); // not again by itself
      api.refuse = ApiException('Something went wrong', status: 500);
      await _bills(c).retry(_kept(c).single.id);
      expect(_kept(c).single.state, OfflineState.waiting); // the server's own trouble: tried again
      api.refuse = null;
      await _bills(c).send();
      expect(_kept(c).single.state, OfflineState.sent);
    });

    test('another person or company never sends it', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      await _bill(c);
      await _settle();
      c.dispose();
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('owner_user', _user('u2')['owner_user']! as String);
      api.down = false;
      final d = await _start(api, fresh: false);
      await _bills(d).send();
      expect((api.asked.length, d.read(offlineCountsProvider).waiting, _kept(d).length), (0, 0, 1));
      d.dispose();
      final kept = [for (final b in asList(jsonDecode(prefs.getString('owner_offline_bills')!))) {...b, 'server': 'https://other.test/api/v1'}];
      await prefs.setString('owner_offline_bills', jsonEncode(kept));
      await prefs.setString('owner_user', _user('u1')['owner_user']! as String);
      final e = await _start(api, fresh: false);
      await _bills(e).send();
      expect(api.asked, isEmpty);
    });

    test('its ready date passed, its number is gone, the total is another', () async {
      final api = _Server();
      final c = await _start(api);
      final old = OfflineBill({
        'id': 'key-00001', 'no': 3, 'state': 'waiting', 'server': c.read(sessionProvider).user == null ? '' : _server, 'userId': 'u1', 'storeId': 's1', 'total': 5000, //
        'order': {'garments': [{'name': 'Shirt'}], 'expectedDeliveryDate': addDays(istToday(), -2), 'dueTime': '18:00'}, 'draft': {'id': 'd9', 'orderNumber': '0009', 'holder': 'h', 'printedTags': [1]},
      });
      await c.read(prefsProvider).setString('owner_offline_bills', jsonEncode([old.json]));
      api.gone = true;
      await _bills(c).send();
      expect(api.asked.last['draftId'], isNull);
      expect(api.asked.last['expectedDeliveryDate'], istToday());
      final b = _kept(c).single;
      expect(b.state, OfflineState.sent);
      expect(b.note, allOf(contains('That day had passed'), contains('#0009 was no longer free'), contains('the phone showed ₹50.00')));
    });

    test('known to be offline: saved at once, sent when the server answers again', () async {
      final api = _Server()..down = true;
      final c = await _start(api);
      c.listen(offlineBillsProvider, (_, _) {});
      c.read(connectionProvider.notifier).heard(false);
      final t = Stopwatch()..start();
      await _bill(c);
      expect(t.elapsedMilliseconds, lessThan(1000));
      api.down = false;
      c.read(connectionProvider.notifier).heard(true);
      await _settle();
      expect(_kept(c).single.state, OfflineState.sent);
    });
  });

  group('saved answers', () {
    late Directory dir;
    setUp(() async => dir = await Directory.systemTemp.createTemp('offline_test'));
    tearDown(() async => dir.existsSync() ? dir.deleteSync(recursive: true) : null);

    test('are shown without internet, per store, not for settings, and go at sign-out', () async {
      final net = _Net();
      final c = ProviderContainer();
      addTearDown(c.dispose);
      final link = c.read(connectionProvider.notifier), cache = OfflineCache(Directory('${dir.path}/o')), store = ActiveStore()..id = 's1';
      final api = Api(tokens: _Tokens(), store: store, onEnded: (_) {}, cache: cache, link: link, dio: Dio(BaseOptions(baseUrl: 'http://x.test'))..httpClientAdapter = net);
      Future<Object?> ask(String path, [Map<String, dynamic>? q]) => api.get(path, query: q).then<Object?>((r) => (r.map['n'], r.saved), onError: (Object e) => (e as ApiException).noAnswer ? 'no answer' : 'error');

      expect(await ask('/admin/dashboard'), (1, false));
      expect(await ask('/admin/gst'), (2, false));
      expect(await ask('/bookings', {'search': 'a'}), (3, false));
      net.mode = 'down';
      expect(await ask('/admin/dashboard'), (1, true));
      expect(link.offline, isTrue);
      expect(await ask('/admin/gst'), 'no answer');
      expect(await ask('/bookings', {'search': 'a'}), 'no answer');
      store.id = 's2';
      expect(await ask('/admin/dashboard'), 'no answer');
      store.id = 's1';
      for (final m in ['gateway', 'wifi page']) {
        net.mode = m;
        expect(await ask('/admin/dashboard'), (1, true), reason: m);
      }
      net.mode = 'refused'; // the server did answer
      expect(await ask('/admin/dashboard'), 'error');
      expect(link.offline, isFalse);
      net.mode = 'slow';
      link.heard(false);
      expect(await ask('/admin/dashboard'), (1, true));
      net.mode = 'down';
      await cache.clear();
      expect(await ask('/admin/dashboard'), 'no answer');
    });

    test('only the newest stay, the price list always', () async {
      final cache = OfflineCache(dir);
      final price = OfflineCache.keyOf('s', null, '/categories', null);
      await cache.put(price, 'prices', 0);
      for (var i = 0; i < 400; i++) {
        await cache.put(OfflineCache.keyOf('s', null, '/bookings/$i', null), i, 0);
      }
      expect(dir.listSync().length, lessThan(400));
      expect((await cache.get(price))?.data, 'prices');
      expect((await cache.get(OfflineCache.keyOf('s', null, '/bookings/399', null)))?.data, 399);
      await cache.clear();
      await cache.put(price, 'late answer of the last person', 0);
      expect(await cache.get(price), isNull);
    });
  });

  testWidgets('the screens fit a small phone and say what happens', (t) async {
    t.view.physicalSize = const Size(360, 740);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final api = _Server();
    final c = await _start(api);
    Future<void> show(Widget page) async {
      await t.pumpWidget(UncontrolledProviderScope(
        container: c,
        child: MaterialApp(
          theme: AppTheme.light(useGoogleFonts: false),
          builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: const TextScaler.linear(1.3)), child: OfflineStrip(onOpen: () {}, child: child!)),
          home: page,
        ),
      ));
      for (var i = 0; i < 6; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
    }

    await show(const PosScreen());
    expect(find.textContaining('Offline'), findsNothing);
    api.down = true;
    c.read(connectionProvider.notifier).heard(false);
    await t.pump();
    expect(find.textContaining('You can still make bills'), findsOneWidget);
    final bill = c.read(billProvider.notifier);
    bill.add('s1', const [Garment(itemId: 'i1', name: 'Shirt', price: 40)]);
    bill.edit((b) => b.copyWith(name: 'Venkataraman Subramanian Iyer', phone: '9820045610'));
    await t.pump();
    await bill.save(const {});
    for (var i = 0; i < 4; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('Bill saved on this phone'), findsOneWidget);
    expect(find.textContaining('1 bill waiting to send'), findsOneWidget);
    expect(t.takeException(), isNull);

    api.down = false;
    await t.pump(const Duration(seconds: 16)); // tried again by itself
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('Bill saved'), findsOneWidget);
    await t.drag(find.byType(Scrollable).first, const Offset(0, -400));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text('Print tags'), findsOneWidget);
    expect(find.text('Next bill', skipOffstage: false), findsOneWidget);

    await show(const OfflineBillsScreen());
    expect(find.textContaining('Order #'), findsOneWidget);
    expect(t.takeException(), isNull);
    api
      ..down = false
      ..refuse = ApiException('The service of Shirt is no longer offered', status: 422);
    bill.newBill();
    c.read(connectionProvider.notifier).heard(false);
    bill.add('s1', const [Garment(itemId: 'i1', name: 'Shirt', price: 40)]);
    bill.edit((b) => b.copyWith(name: 'Venkataraman Subramanian Iyer', phone: '9820045610'));
    await bill.save(const {});
    for (var i = 0; i < 4; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('Needs a look'), findsOneWidget);
    expect(find.text('Open and change'), findsOneWidget);
    expect(find.textContaining('1 bill needs a look'), findsOneWidget);
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox());
    c.dispose();
    await t.pump(const Duration(seconds: 20));
  });

  testWidgets('the whole app: the strip under the pages opens the list, and goes when all is sent', (t) async {
    t.view.physicalSize = const Size(400, 860);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final api = _Server();
    final c = await _start(api);
    Future<void> wait() async {
      for (var i = 0; i < 12; i++) {
        await t.pump(const Duration(milliseconds: 150));
      }
    }

    await t.pumpWidget(UncontrolledProviderScope(container: c, child: const OwnerApp()));
    for (var i = 0; i < 4; i++) {
      await wait();
    }
    api.down = true;
    c.read(connectionProvider.notifier).heard(false);
    await wait();
    final bill = c.read(billProvider.notifier);
    bill.add('s1', const [Garment(itemId: 'i1', name: 'Shirt', price: 40)]);
    bill.edit((b) => b.copyWith(name: 'Meera', phone: '9820045610'));
    await bill.save(const {});
    await wait();
    await t.tap(find.textContaining('1 bill waiting to send'));
    await wait();
    expect(find.text('Offline bills'), findsOneWidget);
    expect(find.text('Waiting to send'), findsOneWidget);
    await t.tap(find.textContaining('1 bill waiting to send')); // already open
    await wait();
    expect(find.text('Offline bills'), findsOneWidget);
    api.down = false;
    await t.tap(find.text('Send now'));
    await wait();
    expect(find.textContaining('waiting to send'), findsNothing);
    expect(find.text('Sent'), findsWidgets);
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox());
    c.dispose();
    await t.pump(const Duration(seconds: 40));
  });
}

const _server = 'http://10.0.2.2:5002/api/v1';

class _Tokens implements TokenStorage {
  @override
  Future<String?> accessToken() async => 't';
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

class _Net implements HttpClientAdapter {
  String mode = 'up';
  int n = 0;
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? s, Future<void>? cancel) async {
    const json = {'content-type': ['application/json']}, html = {'content-type': ['text/html']};
    switch (mode) {
      case 'down':
        throw const SocketException('no route');
      case 'gateway':
        return ResponseBody.fromString('<html>Bad gateway</html>', 502, headers: html);
      case 'wifi page':
        return ResponseBody.fromString('<html>Sign in to Wi-Fi</html>', 200, headers: html);
      case 'refused':
        return ResponseBody.fromString('{"success":false,"message":"No"}', 422, headers: json);
      case 'slow':
        await Future<void>.delayed(const Duration(seconds: 4));
    }
    return ResponseBody.fromString('{"success":true,"data":{"n":${++n}}}', 200, headers: json);
  }

  @override
  void close({bool force = false}) {}
}
