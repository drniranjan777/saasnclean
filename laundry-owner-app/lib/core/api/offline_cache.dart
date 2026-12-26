import 'dart:convert';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Null: nothing is kept (tests, or a phone without a folder for it). Set in main().
final offlineCacheProvider = Provider<OfflineCache?>((ref) => null);

/// The last good answers of the server, kept on the phone to show while there is no internet. Emptied at sign-out.
class OfflineCache {
  OfflineCache(this.dir);
  final Directory dir;

  static const _maxFiles = 300;
  static const _maxChars = 8 * 1024 * 1024;

  // What the daily work needs. Not here: settings (saving an old copy would undo someone's change), who the user is,
  // the subscription, bills on hold and anything that is searched for.
  static final _counter = RegExp(r'^/(admin/pos/config|admin/locations|cart/favorites|categories(/[^/]+/items)?)$');
  static final _shown = RegExp(
      r'^/(bookings(/[^/]+)?|admin/bookings/(summary|status-counts|[^/]+/(garments|invoice|events))|admin/dashboard|admin/pos/stats|admin/users(/[^/]+)?|admin/invoices|admin/delivery-boys|admin/reports(/[^/]+)?)$');

  static bool keeps(String path, Map<String, dynamic>? query) =>
      _counter.hasMatch(path) || (_shown.hasMatch(path) && '${query?['search'] ?? ''}'.isEmpty);

  /// Counts up at every sign-out: an answer asked for before it is not kept after it
  int epoch = 0;
  int _puts = 0;
  Future<void> _busy = Future.value(); // one file step at a time

  static String keyOf(String server, String? store, String path, Map<String, dynamic>? query) {
    final q = [for (final e in (query ?? const {}).entries) if (e.value != null && e.value != '') '${e.key}=${e.value}']..sort();
    return [server, store ?? '', path, ...q].join('\n');
  }

  File _file(String key) {
    // FNV-1a, twice; the key inside the file settles a clash
    var a = 0x811c9dc5, b = 0x01000193;
    for (final c in utf8.encode(key)) {
      a = ((a ^ c) * 0x01000193) & 0xffffffff;
      b = ((b + c) * 0x0100019d ^ (b >> 7)) & 0xffffffff;
    }
    final kind = _counter.hasMatch(key.split('\n')[2]) ? 'c' : 's';
    return File('${dir.path}/$kind${a.toRadixString(16)}_${b.toRadixString(16)}.json');
  }

  Future<T> _next<T>(Future<T> Function() step) {
    final r = _busy.then((_) => step());
    _busy = r.then((_) {}, onError: (_) {});
    return r;
  }

  Future<void> put(String key, Object? data, int asked) => _next(() async {
        if (asked != epoch) return;
        try {
          final text = jsonEncode({'key': key, 'data': data});
          if (text.length > _maxChars) return;
          await dir.create(recursive: true);
          final f = _file(key), part = File('${f.path}.part');
          await part.writeAsString(text, flush: true);
          await part.rename(f.path); // never half a file
          if (++_puts % 50 == 0) await _tidy();
        } catch (_) {/* no room: the app works on without it */}
      });

  /// The kept answer, or null
  Future<({Object? data})?> get(String key) => _next(() async {
        try {
          final f = _file(key);
          if (!await f.exists()) return null;
          final m = jsonDecode(await f.readAsString());
          return m is Map && m['key'] == key ? (data: m['data']) : null;
        } catch (_) {
          return null;
        }
      });

  /// Only the newest stay; the price list (c…) always does
  Future<void> _tidy() async {
    final files = [
      await for (final f in dir.list())
        if (f is File && !f.uri.pathSegments.last.startsWith('c')) (f, (await f.stat()).modified),
    ];
    if (files.length <= _maxFiles) return;
    files.sort((x, y) => y.$2.compareTo(x.$2));
    for (final (f, _) in files.skip(_maxFiles)) {
      await f.delete();
    }
  }

  Future<void> clear() {
    epoch++;
    return _next(() async {
      try {
        if (await dir.exists()) await dir.delete(recursive: true);
      } catch (_) {/* overwritten by the next answers */}
    });
  }
}
