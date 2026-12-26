import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config/env.dart';
import '../utils/format.dart';
import 'connection.dart';
import 'offline_cache.dart';
import 'token_storage.dart';

/// The server's `{ success, message, data }` envelope.
class ApiResult {
  const ApiResult(this.data, this.message, {this.saved = false});
  final dynamic data;
  final String message;
  final bool saved; // the copy on the phone: the server didn't answer

  Map<String, dynamic> get map => asMap(data);
  List<Map<String, dynamic>> get list => asList(data);
}

/// A failure with a message that can be shown to the user as is.
class ApiException implements Exception {
  ApiException(this.message, {this.status, this.code, this.details = const {}, bool gateway = false}) : noAnswer = status == null || gateway;

  final String message;
  final int? status; // null: no answer from the server
  final String? code; // machine code in errors: [{ code }], e.g. DRAFT_OPEN
  final Map<String, dynamic> details; // that error's other fields

  final bool noAnswer; // no internet, or the store's server is down: nobody said yes or no

  factory ApiException.from(Object error) {
    if (error is ApiException) return error;
    if (error is DioException) {
      final status = error.response?.statusCode;
      final data = error.response?.data;
      if (data is Map) {
        final errors = asList(data['errors']);
        final coded = errors.where((e) => e['code'] != null).firstOrNull;
        final first = errors.map((e) => str(e['msg'])).where((m) => m.isNotEmpty).firstOrNull;
        final message = str(data['message']);
        return ApiException(
          (message.isEmpty || message == 'Validation failed') && first != null ? first : (message.isEmpty ? 'Something went wrong. Please try again.' : message),
          status: status,
          code: coded?['code'] as String?,
          details: coded ?? const {},
        );
      }
      // 502-504 without a message of ours come from in front of the server, which is down
      if (status == null || (status >= 502 && status <= 504)) return ApiException.unreachable(status);
      return ApiException('Something went wrong. Please try again.', status: status);
    }
    return ApiException('Something went wrong. Please try again.', status: 0);
  }

  factory ApiException.unreachable([int? status]) =>
      ApiException("Can't reach the server. Check your internet connection and try again.", status: status, gateway: true);

  @override
  String toString() => message;
}

/// Why the session ended; the session controller signs out and the login page shows it once.
final sessionEndedProvider = Provider<StreamController<String>>((ref) {
  final c = StreamController<String>.broadcast();
  ref.onDispose(c.close);
  return c;
});

/// The server refused a request because the business's subscription has ended (session/subscription.dart asks again).
final subscriptionEndedProvider = Provider<StreamController<void>>((ref) {
  final c = StreamController<void>.broadcast();
  ref.onDispose(c.close);
  return c;
});

/// The store sent with every request (X-Location-Id); null = all stores. Kept by the store scope (store_scope.dart).
class ActiveStore {
  String? id;
}

final activeStoreProvider = Provider<ActiveStore>((ref) => ActiveStore());

final apiProvider = Provider<Api>((ref) => Api(
      tokens: ref.watch(tokenStorageProvider),
      store: ref.watch(activeStoreProvider),
      onEnded: (why) => ref.read(sessionEndedProvider).add(why),
      onLocked: () => ref.read(subscriptionEndedProvider).add(null),
      cache: ref.watch(offlineCacheProvider),
      link: ref.watch(connectionProvider.notifier),
    ));

// Answers given when the account may no longer use the app at all (anything else with 403 is one refused step)
final _ended = RegExp('account has been blocked|not linked to a location|location is not active', caseSensitive: false);

/// Small typed front of dio for the store API. Every call returns the envelope or throws [ApiException].
class Api {
  Api({required TokenStorage tokens, required ActiveStore store, required void Function(String) onEnded, void Function()? onLocked, this.cache, this.link, Dio? dio})
      : _store = store,
        dio = dio ??
            Dio(BaseOptions(
              baseUrl: Server.apiBaseUrl,
              connectTimeout: const Duration(seconds: 15),
              receiveTimeout: const Duration(seconds: 30),
              contentType: Headers.jsonContentType,
            )) {
    this.dio.interceptors.add(_AuthInterceptor(this.dio, tokens, store, onEnded, onLocked));
  }

  final Dio dio;
  final ActiveStore _store;
  final OfflineCache? cache;
  final Connection? link;

  /// How long to wait before showing the copy on the phone, and when the last request already had no answer
  static const patience = Duration(seconds: 12), offlinePatience = Duration(seconds: 3);

  /// Without an answer, what was kept of the last one ([ApiResult.saved]), for the pages of the daily work
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async {
    final c = cache;
    if (c == null || !OfflineCache.keeps(path, query)) return _send('GET', path, query: query, storeId: storeId);
    final key = OfflineCache.keyOf(Server.apiBaseUrl, storeId ?? _store.id, path, query), asked = c.epoch;
    final live = _send('GET', path, query: query, storeId: storeId).then((r) {
      c.put(key, r.data, asked);
      return r;
    });
    Future<ApiResult?> kept() async => switch (await c.get(key)) { final k? when asked == c.epoch => ApiResult(k.data, '', saved: true), _ => null };
    try {
      return await live.timeout(link?.offline ?? false ? offlinePatience : patience);
    } on TimeoutException {
      final k = await kept();
      if (k == null) return live;
      live.ignore();
      link?.heard(false);
      return k;
    } on ApiException catch (e) {
      final k = e.noAnswer ? await kept() : null;
      if (k == null) rethrow;
      return k;
    }
  }

  Future<ApiResult> post(String path, [Object? body, String? storeId]) => _send('POST', path, body: body, storeId: storeId);
  Future<ApiResult> put(String path, [Object? body, String? storeId]) => _send('PUT', path, body: body, storeId: storeId);
  Future<ApiResult> patch(String path, [Object? body]) => _send('PATCH', path, body: body);
  Future<ApiResult> delete(String path, {Object? body, Map<String, dynamic>? query, String? storeId}) =>
      _send('DELETE', path, body: body, query: query, storeId: storeId);

  /// Empty query values are left out. [storeId] pins the request to a store, whatever is picked in the app.
  Future<ApiResult> _send(String method, String path, {Object? body, Map<String, dynamic>? query, String? storeId}) async {
    try {
      final q = query == null ? null : ({...query}..removeWhere((_, v) => v == null || v == ''));
      final res = await dio.request<dynamic>(path,
          data: body, queryParameters: q, options: Options(method: method, extra: {'storeId': ?storeId}));
      // A Wi-Fi sign-in page answers in place of the server
      if (res.data case final String s when s.trimLeft().startsWith('<')) throw ApiException.unreachable();
      link?.heard(true);
      final m = asMap(res.data);
      return ApiResult(m['data'], str(m['message']));
    } catch (e) {
      final x = ApiException.from(e);
      if (e is DioException || x.noAnswer) link?.heard(!x.noAnswer);
      throw x;
    }
  }
}

/// Adds the token and the store, and on a 401 refreshes the token once and retries. Queued, so parallel requests that
/// all get 401 share a single refresh.
class _AuthInterceptor extends QueuedInterceptor {
  _AuthInterceptor(this.dio, this.tokens, this.store, this.onEnded, this.onLocked);

  final Dio dio;
  final TokenStorage tokens;
  final ActiveStore store;
  final void Function(String) onEnded;
  final void Function()? onLocked;

  bool _signIn(RequestOptions o) => o.path.endsWith('/admin/login') || o.path.endsWith('/admin/password/forgot'); // nobody's session

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    if (!_signIn(options)) {
      final token = await tokens.accessToken();
      options.baseUrl = Server.apiBaseUrl; // the token's own server (it changes when signing in to another company)
      if (token != null) options.headers['Authorization'] = 'Bearer $token';
      final id = options.extra['storeId'] ?? store.id;
      if (id != null) options.headers['X-Location-Id'] = id;
    }
    handler.next(options);
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    final o = err.requestOptions;
    final status = err.response?.statusCode;
    if (_signIn(o)) return handler.next(err);
    // A late answer from the company signed out of: it says nothing about this session, and must not get its token
    if (o.baseUrl != Server.apiBaseUrl) return handler.next(err);
    if (status == 402) onLocked?.call();
    if (status == 403) {
      final data = err.response?.data;
      final message = data is Map ? str(data['message']) : '';
      if (_ended.hasMatch(message)) await _end('$message. Please contact the owner.'.replaceAll('..', '.'));
      return handler.next(err);
    }
    if (status != 401 || o.extra['retried'] == true) return handler.next(err);

    // Another request may have refreshed it while this one waited in the queue
    final current = await tokens.accessToken();
    final sent = str(o.headers['Authorization']).replaceFirst('Bearer ', '');
    String? token = current != null && current != sent ? current : null;
    if (token == null) {
      final refresh = await tokens.refreshToken();
      if (refresh == null) {
        if (current != null) await _end('Your session ended. Please sign in again.');
        return handler.next(err);
      }
      try {
        // A bare Dio, so this call doesn't come back through this interceptor
        final res = await Dio(BaseOptions(baseUrl: o.baseUrl, connectTimeout: o.connectTimeout, receiveTimeout: o.receiveTimeout))
            .post<dynamic>('/auth/refresh-token', data: {'refreshToken': refresh});
        token = asMap(asMap(res.data)['data'])['token'] as String?;
        if (token == null) throw StateError('no token');
        if (o.baseUrl != Server.apiBaseUrl) return handler.next(err); // signed in to another company meanwhile
        await tokens.save(access: token);
      } on DioException catch (e) {
        if (e.response?.statusCode == 401) await _end('Your session ended. Please sign in again.');
        return handler.next(err);
      } catch (_) {
        return handler.next(err);
      }
    }
    try {
      o.headers['Authorization'] = 'Bearer $token';
      o.extra['retried'] = true;
      handler.resolve(await Dio(dio.options).fetch<dynamic>(o));
    } on DioException catch (e) {
      handler.next(e);
    }
  }

  Future<void> _end(String why) async {
    await tokens.clear();
    onEnded(why);
  }
}
