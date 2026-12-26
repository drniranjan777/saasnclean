import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:istreecare_user/core/network/api_exception.dart';
import 'package:istreecare_user/core/storage/prefs.dart';
import 'package:istreecare_user/core/storage/token_storage.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/features/account/presentation/delete_account_screen.dart';
import 'package:istreecare_user/features/auth/application/session_controller.dart';
import 'package:istreecare_user/features/auth/data/auth_models.dart';
import 'package:istreecare_user/features/auth/data/auth_repository.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Tokens extends Fake implements TokenStorage {
  bool cleared = false;

  @override
  Future<void> clear() async => cleared = true;
}

/// Answers as the server would, and notes what it was asked.
class _Server implements HttpClientAdapter {
  final asked = <String>[];
  String status = '{"canDelete":true,"openOrders":[],"unpaidOrders":[],"amountOwed":0,"walletBalance":0,"membership":"Gold"}';
  int statusCode = 200;

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    asked.add('${o.method} ${o.path} ${o.data ?? ''}'.trim());
    ResponseBody json(int code, String s) => ResponseBody.fromString(s, code, headers: {'content-type': ['application/json']});
    if (o.path == '/profile/deletion') {
      return json(statusCode, statusCode == 200 ? '{"success":true,"data":$status}' : '{"success":false,"message":"Route not found: /api/v1/profile/deletion"}');
    }
    if (o.method == 'DELETE' && (o.data as Map)['otp'] != '4821') return json(422, '{"success":false,"message":"Invalid OTP. 4 attempts remaining."}');
    return json(200, '{"success":true}');
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late _Server server;
  late _Tokens tokens;
  late ProviderContainer container;

  Future<void> open(WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final dio = Dio(BaseOptions(baseUrl: 'http://store.test'))..httpClientAdapter = server;
    container = ProviderContainer(overrides: [
      sharedPrefsProvider.overrideWithValue(prefs),
      authRepositoryProvider.overrideWithValue(AuthRepository(dio, tokens)),
    ]);
    addTearDown(container.dispose);
    container.read(sessionProvider.notifier).signedIn(AppUser.fromJson({'id': 'u1', 'name': 'Asha', 'phone': '9876543210', 'role': 'customer'}));
    final router = GoRouter(initialLocation: '/delete-account', routes: [
      GoRoute(path: '/delete-account', builder: (_, _) => const DeleteAccountScreen()),
      GoRoute(path: '/help', builder: (_, _) => const Text('Help page')),
      GoRoute(path: '/orders', builder: (_, _) => const Text('Orders page')),
    ]);
    addTearDown(router.dispose);
    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: MaterialApp.router(theme: AppTheme.light(useGoogleFonts: false), routerConfig: router),
    ));
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, String label) async {
    await tester.ensureVisible(find.text(label));
    await tester.tap(find.text(label));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump(const Duration(milliseconds: 300));
  }

  setUp(() {
    server = _Server();
    tokens = _Tokens();
  });

  for (final size in const [Size(320, 640), Size(430, 932)]) {
    testWidgets('says what goes, asks for the code and deletes: ${size.width.toInt()} wide', (tester) async {
      tester.view.physicalSize = size * 3;
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await open(tester);
      expect(find.text('What is deleted'), findsOneWidget);
      expect(find.text('Your Gold membership, without a refund'), findsOneWidget);
      await tap(tester, 'Continue');
      expect(server.asked.last, 'POST /profile/deletion/otp');
      expect(find.text('+91 9876543210'), findsOneWidget);

      // A wrong code: the reason, and still signed in
      await tester.enterText(find.byType(TextField), '1111');
      await tester.pump();
      expect(server.asked.where((a) => a.startsWith('DELETE')), isEmpty); // the last digit alone deletes nothing
      await tap(tester, 'Delete my account');
      expect(find.text('Invalid OTP. 4 attempts remaining.'), findsOneWidget);
      expect(container.read(sessionProvider).isSignedIn, isTrue);
      expect(tokens.cleared, isFalse);

      await tester.enterText(find.byType(TextField), '4821');
      await tester.pump();
      await tap(tester, 'Delete my account');
      expect(server.asked.last, 'DELETE /profile {otp: 4821}');
      expect(container.read(sessionProvider).status, SessionStatus.signedOut);
      expect(tokens.cleared, isTrue);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('shows what must be settled first, and no way to go on', (tester) async {
    server.status = '{"canDelete":false,"openOrders":["0012"],"unpaidOrders":["0009"],"amountOwed":60,"walletBalance":250,"membership":null}';
    await open(tester);
    expect(find.text("You can't delete it yet"), findsOneWidget);
    expect(find.textContaining('#0012'), findsOneWidget);
    expect(find.text('₹60 is still to be paid'), findsOneWidget);
    expect(find.text('₹250 is in your wallet'), findsOneWidget);
    expect(find.text('Keep my account'), findsOneWidget);
    expect(find.text('Continue'), findsNothing);
    await tester.ensureVisible(find.text('Contact us'));
    await tester.tap(find.text('Contact us'));
    await tester.pumpAndSettle();
    expect(find.text('Help page'), findsOneWidget);
  });

  testWidgets("a store's older server: contact us, without its technical message", (tester) async {
    server.statusCode = 404;
    await open(tester);
    expect(find.text('Contact us to delete your account'), findsOneWidget);
    expect(find.textContaining('Route not found'), findsNothing);
  });

  test('the older server is told apart from other errors', () async {
    server.statusCode = 404;
    final repo = AuthRepository(Dio(BaseOptions(baseUrl: 'http://store.test'))..httpClientAdapter = server, tokens);
    await expectLater(repo.deletionStatus(), throwsA(isA<ApiException>().having((e) => e.statusCode, 'status', 404)));
  });
}
