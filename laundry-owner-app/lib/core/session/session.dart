import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../api/offline_cache.dart';
import '../api/token_storage.dart';
import '../config/env.dart';
import '../utils/format.dart';
import '../utils/roles.dart';
import 'company.dart';

/// Loaded once in main() and injected with an override, so providers can read it synchronously.
final prefsProvider = Provider<SharedPreferences>((ref) => throw UnimplementedError('overridden in main()'));

/// The store the owner picked (kept by store_scope.dart)
const storePickKey = 'owner_store_id';

class StoreUser {
  StoreUser(this.json);
  final Map<String, dynamic> json;

  String get id => str(json['id']);
  String get name => str(json['name']).isEmpty ? 'Signed in' : str(json['name']);
  String get email => str(json['email']);
  String get role => str(json['role']);
  Map<String, dynamic> get location => asMap(json['location']);
  bool get isOwner => role == 'admin';

  /// Works at one store (manager, counter or workshop staff)
  bool get bound => !isOwner;
}

class Session {
  const Session({this.user, this.notice});
  final StoreUser? user;
  final String? notice; // why the app just signed out, for the login page

  bool get signedIn => user != null;
}

/// The signed-in store user. The copy saved at sign-in opens the app at once; [check] keeps it in step with the server
/// (the owner can change a person's level or store on the Team page while they are signed in).
class SessionController extends Notifier<Session> {
  static const _key = 'owner_user';
  DateTime _lastCheck = DateTime(2000);

  @override
  Session build() {
    final sub = ref.watch(sessionEndedProvider).stream.listen((why) => _leave(why));
    ref.onDispose(sub.cancel);
    final saved = ref.read(prefsProvider).getString(_key);
    // Signed in before Company Codes: there is no server to go to, so sign in again
    if (saved == null || (Env.usesCompanyCode && savedCompany(ref.read(prefsProvider)) == null)) return const Session();
    try {
      final user = StoreUser(asMap(jsonDecode(saved)));
      return storeRoles.contains(user.role) ? Session(user: user) : const Session();
    } catch (_) {
      return const Session();
    }
  }

  /// [company]: where to sign in (null without Company Codes)
  Future<void> signIn(String email, String password, {Company? company}) async {
    final prefs = ref.read(prefsProvider);
    if (company != null) {
      final was = Server.apiBaseUrl;
      useCompany(company);
      if (was != company.apiUrl) ref.invalidate(apiProvider); // and with it everything loaded from the other server
    }
    final res = await ref.read(apiProvider).post('/admin/login', {'email': email.trim(), 'password': password});
    final user = StoreUser(asMap(res.map['user']));
    if (!storeRoles.contains(user.role)) throw ApiException("This account can't use the store app.");
    await ref.read(tokenStorageProvider).save(access: str(res.map['token']), refresh: res.map['refreshToken'] as String?);
    if (company != null) {
      // A store picked at another company means nothing here
      if (savedCompany(prefs)?.code != company.code) await prefs.remove(storePickKey);
      await saveCompany(prefs, company);
    }
    await ref.read(offlineCacheProvider)?.clear();
    await prefs.setString(_key, jsonEncode(user.json));
    await prefs.remove('owner_locked'); // said of the store signed in to before
    _lastCheck = DateTime.now();
    // The store's currency and clock, before the first page shows a price
    try {
      useCountry(asMap((await ref.read(apiProvider).get('/admin/store-subscription')).map['country']));
    } catch (_) {/* an older server: India */}
    state = Session(user: user);
  }

  /// "Forgot password": the server emails this person a link to choose a new one. Asked of the company's own server,
  /// without signing in or changing the company saved here.
  Future<void> forgotPassword(String email, {Company? company}) async {
    final was = Server.apiBaseUrl, name = Server.name;
    if (company != null && was != company.apiUrl) {
      useCompany(company);
      ref.invalidate(apiProvider);
    }
    try {
      await ref.read(apiProvider).post('/admin/password/forgot', {'email': email.trim()});
    } on ApiException catch (e) {
      throw e.status == 404 ? ApiException("This store's server can't send the link yet. Please ask NClean support for a new password.") : e;
    } finally {
      if (Server.apiBaseUrl != was) {
        Server.apiBaseUrl = was;
        Server.name = name;
        ref.invalidate(apiProvider);
      }
    }
  }

  /// Ask the server who this is now (on start and when the app comes back into view, at most once a minute).
  Future<void> check() async {
    final was = state.user;
    if (was == null || DateTime.now().difference(_lastCheck).inSeconds < 60) return;
    _lastCheck = DateTime.now();
    try {
      final me = StoreUser((await ref.read(apiProvider).get('/admin/me')).map);
      if (me.id != was.id || state.user?.id != was.id) return;
      await ref.read(prefsProvider).setString(_key, jsonEncode(me.json));
      if (me.role != was.role || me.location['id'] != was.location['id']) state = Session(user: me);
    } on ApiException catch (e) {
      // Not a store user any more. Anything else (offline, server busy) keeps the app as it is.
      if (e.status == 403 && e.message.toLowerCase().contains('permission')) {
        await _leave('Your account can no longer use the store app. Please contact the owner.');
      }
    }
  }

  Future<void> signOut() => _leave(null);

  Future<void> _leave(String? why) async {
    if (state.user == null) return;
    state = Session(notice: why);
    await ref.read(tokenStorageProvider).clear();
    await ref.read(prefsProvider).remove(_key);
    await ref.read(offlineCacheProvider)?.clear(); // the next person must not see it
  }
}

final sessionProvider = NotifierProvider<SessionController, Session>(SessionController.new);

/// The signed-in user's role ('' when signed out)
final roleProvider = Provider<String>((ref) => ref.watch(sessionProvider).user?.role ?? '');
