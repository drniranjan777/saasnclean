import 'dart:convert';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/config/env.dart';
import 'package:laundry_owner/core/session/company.dart';
import 'package:laundry_owner/core/session/session.dart';
import 'package:laundry_owner/core/session/store_scope.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Run with Company Codes on: flutter test --dart-define=DIRECTORY_URL=http://directory.test test/company_test.dart
/// (without it the first group is skipped).

/// One client's server: signs anyone in with its own token and notes what each request carried.
class _Client {
  _Client(this.name);
  final String name;
  late final HttpServer http;
  final seen = <(String path, String? token, String? store)>[];
  bool old = false; // a server from before "Forgot password"
  bool expired = false; // answer 401 to everything but the sign-in

  Company get company => Company(code: name.toUpperCase(), name: '$name Laundry', apiUrl: 'http://127.0.0.1:${http.port}/api/v1');

  Future<void> start() async {
    http = await HttpServer.bind('127.0.0.1', 0);
    http.listen((r) async {
      await r.drain<void>();
      final path = r.uri.path.replaceFirst('/api/v1', '');
      seen.add((path, r.headers.value('authorization'), r.headers.value('x-location-id')));
      final late = path == '/slow';
      if (late) await Future<void>.delayed(const Duration(milliseconds: 300));
      final no = late || (expired && path != '/admin/login');
      r.response.statusCode = no ? 401 : (old && path == '/admin/password/forgot' ? 404 : 200);
      r.response.headers.contentType = ContentType.json;
      r.response.write(jsonEncode(no
          ? {'success': false, 'message': 'Token expired'}
          : {
              'success': true,
              'data': switch (path) {
                '/admin/login' => {'token': 'token-$name', 'refreshToken': 'refresh-$name', 'user': {'id': 'same-id', 'name': name, 'role': 'admin'}},
                '/admin/locations' => [{'id': 'store-$name', 'name': '$name store'}],
                _ => <String, dynamic>{},
              }
            }));
      await r.response.close();
    });
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null; // real requests to the servers above

  group('Company Codes', () {
    late _Client alpha, beta;
    late ProviderContainer c;
    late SharedPreferences prefs;

    Future<void> open(Map<String, Object> saved) async {
      SharedPreferences.setMockInitialValues(saved);
      prefs = await SharedPreferences.getInstance();
      Server.apiBaseUrl = savedCompany(prefs)?.apiUrl ?? Env.apiBaseUrl; // as main() does
      c = ProviderContainer(retry: (_, _) => null, overrides: [prefsProvider.overrideWithValue(prefs)]);
    }

    setUp(() async {
      FlutterSecureStorage.setMockInitialValues({});
      alpha = _Client('alpha');
      beta = _Client('beta');
      await alpha.start();
      await beta.start();
      await open({});
    });
    tearDown(() async {
      c.dispose();
      await alpha.http.close(force: true);
      await beta.http.close(force: true);
    });

    SessionController session() => c.read(sessionProvider.notifier);

    test('each company gets only its own token, store and data', () async {
      await session().signIn('a@b.c', 'x', company: alpha.company);
      expect((await c.read(storesProvider.future)).single['name'], 'alpha store');
      c.read(storeScopeProvider.notifier).pick('store-alpha');
      await c.read(apiProvider).get('/orders');
      expect(alpha.seen.last, ('/orders', 'Bearer token-alpha', 'store-alpha'));
      expect(mediaUrl('/uploads/a.png'), 'http://127.0.0.1:${alpha.http.port}/uploads/a.png');

      await session().signOut();
      await session().signIn('a@b.c', 'x', company: beta.company);
      expect(beta.seen.first, ('/admin/login', null, null));
      expect((await c.read(storesProvider.future)).single['name'], 'beta store'); // not the list kept from alpha
      expect(c.read(storeScopeProvider), null);
      final before = alpha.seen.length;
      await c.read(apiProvider).get('/orders');
      expect(beta.seen.last, ('/orders', 'Bearer token-beta', null));
      expect(alpha.seen.length, before);
      expect(mediaUrl('/uploads/a.png'), 'http://127.0.0.1:${beta.http.port}/uploads/a.png');
    });

    test('a late "session ended" from the old company does not sign out of the new one', () async {
      await session().signIn('a@b.c', 'x', company: alpha.company);
      final slow = c.read(apiProvider).get('/slow').then<Object?>((_) => null, onError: (Object e) => e);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      await session().signOut();
      await session().signIn('a@b.c', 'x', company: beta.company);
      expect(await slow, isA<ApiException>());
      expect(c.read(sessionProvider).signedIn, true);
      expect(alpha.seen.where((r) => r.$2 == 'Bearer token-beta'), isEmpty);
      expect(alpha.seen.where((r) => r.$1 == '/auth/refresh-token'), isEmpty);
    });

    test('a forgotten password is asked of the company typed in, and changes nothing here', () async {
      await session().signIn('a@b.c', 'x', company: alpha.company);
      await session().signOut();
      await session().forgotPassword(' a@b.c ', company: beta.company);
      expect(beta.seen.single, ('/admin/password/forgot', null, null));
      expect(alpha.seen.where((r) => r.$1 == '/admin/password/forgot'), isEmpty);
      expect((Server.apiBaseUrl, savedCompany(prefs)?.code), (alpha.company.apiUrl, 'ALPHA'));
      beta.old = true;
      await expectLater(session().forgotPassword('a@b.c', company: beta.company), throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('NClean support'))));
      expect(Server.apiBaseUrl, alpha.company.apiUrl);
      await session().signIn('a@b.c', 'x', company: beta.company);
      expect(c.read(sessionProvider).signedIn, true);
    });

    test('opens again on the same company, and a sign-in from before Company Codes starts over', () async {
      await session().signIn('a@b.c', 'x', company: beta.company);
      final saved = {for (final k in prefs.getKeys()) k: prefs.get(k)!};
      c.dispose();
      await open(saved);
      expect(c.read(sessionProvider).signedIn, true);
      expect(Server.apiBaseUrl, beta.company.apiUrl);
      c.dispose();
      await open({...saved}..remove('owner_company'));
      expect(c.read(sessionProvider).signedIn, false);
    });
  }, skip: Env.usesCompanyCode ? false : 'needs --dart-define=DIRECTORY_URL');

  test('without Company Codes a saved company is ignored', () async {
    SharedPreferences.setMockInitialValues({'owner_company': jsonEncode({'code': 'A', 'name': 'A', 'apiUrl': 'https://a.example.com/api/v1'})});
    expect(savedCompany(await SharedPreferences.getInstance()), null);
  }, skip: Env.usesCompanyCode);
}
