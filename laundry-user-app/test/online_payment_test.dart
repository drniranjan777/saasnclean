import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:istreecare_user/core/network/api_exception.dart';
import 'package:istreecare_user/core/utils/format.dart';
import 'package:istreecare_user/features/checkout/data/checkout_repository.dart';
import 'package:istreecare_user/features/checkout/data/online_payment.dart';
import 'package:istreecare_user/features/checkout/presentation/order_placed_screen.dart';
import 'package:istreecare_user/features/onboarding/data/onboarding_repository.dart';

class _Config extends AppConfigController {
  _Config(this.config);
  final AppConfig config;
  @override
  AppConfig? build() => config;
}

void main() {
  tearDown(() => currencySymbol = '₹');

  test('app config: another country, and a server from before', () {
    final c = AppConfig.fromJson({'currencySymbol': 'AED ', 'payment': {'online': true, 'gateway': 'telr'}});
    expect((c.currencySymbol, c.onlinePayment, c.gateway), ('AED ', true, 'telr'));
    final old = AppConfig.fromJson({});
    expect((old.currencySymbol, old.onlinePayment, old.gateway), ('₹', true, 'razorpay'));
    expect(AppConfig.fromJson({'payment': {'online': false, 'gateway': null}}).onlinePayment, isFalse);
  });

  test('prices are in the store\'s currency', () {
    expect(rupees(99.5), '₹99.50');
    expect(PaymentMethod.online.label, 'UPI / Card');
    currencySymbol = 'AED ';
    expect(rupees(120), 'AED 120');
    expect(PaymentMethod.online.label, 'Card');
  });

  test('a payment on the gateway\'s own page', () {
    final p = RazorpayOrder.fromJson({'gateway': 'stripe', 'checkoutId': 'c1', 'checkoutUrl': 'https://pay.example/x', 'orderId': 'c1', 'amount': 4200, 'currency': 'AED', 'key': ''});
    expect((p.checkoutId, p.checkoutUrl, p.currency), ('c1', 'https://pay.example/x', 'AED'));
  });

  test('when online payment is offered', () {
    String? problem(AppConfig c) {
      final box = ProviderContainer(overrides: [appConfigProvider.overrideWith(() => _Config(c))]);
      addTearDown(box.dispose);
      return box.read(onlinePaymentProblemProvider);
    }

    expect(problem(const AppConfig(gateway: 'telr')), isNull);
    expect(problem(const AppConfig(onlinePayment: false)), 'Not available right now');
  });

  test('paid, but the connection drops: asked again, and never told to pay twice', () async {
    var asked = 0;
    Future<void> run(List<Object?> answers) => confirmPaid(() async {
          final a = answers[asked++];
          if (a != null) throw a;
        }, wait: Duration.zero);
    await run([ApiException('no net'), ApiException('busy', statusCode: 502), null]);
    expect(asked, 3);
    for (final answers in [
      [for (var i = 0; i < 3; i++) ApiException('no net')],
      [ApiException('Payment has not been completed', statusCode: 400)],
    ]) {
      asked = 0;
      await expectLater(run(answers), throwsA(isA<PaymentUnconfirmed>().having((e) => e.message, 'message', contains("don't pay again"))));
      expect(asked, answers.length);
    }
  });

  testWidgets('an order whose online payment was closed is not "Pay on delivery"', (t) async {
    PlacedOrder order(Object? payment) => PlacedOrder.fromJson({'booking': {'id': 'b1', 'orderNumber': '0012', 'total': 91, 'paymentStatus': 'pending'}, 'payment': payment});
    const razorpay = {'orderId': 'order_1', 'amount': 9100, 'currency': 'INR', 'key': 'rzp_test_x'};
    await t.pumpWidget(MaterialApp(home: OrderPlacedScreen(order: order(razorpay), paid: false, note: 'Payment cancelled.')));
    expect(find.text('Pending'), findsOneWidget);
    expect(find.text('Pay on delivery'), findsNothing);
    await t.pumpWidget(MaterialApp(home: OrderPlacedScreen(order: order(null), paid: false)));
    expect(find.text('Pay on delivery'), findsOneWidget);
  });

  testWidgets('waits for the payment: a failed card keeps waiting, paid closes', (t) async {
    final answers = ['open', 'failed', 'paid'];
    String? result;
    await t.pumpWidget(MaterialApp(
      home: Builder(
        builder: (c) => TextButton(
          onPressed: () async => result = await showDialog<String>(
            context: c,
            barrierDismissible: false,
            builder: (_) => PaymentWaitDialog(status: () async => answers.removeAt(0), openAgain: () async => true),
          ),
          child: const Text('go'),
        ),
      ),
    ));
    await t.tap(find.text('go'));
    await t.pump();
    await t.pump(const Duration(seconds: 1));
    expect(find.text('Complete your payment'), findsOneWidget);
    await t.pump(const Duration(seconds: 4));
    await t.pump(const Duration(seconds: 4));
    expect(find.textContaining("didn't go through"), findsOneWidget);
    await t.pump(const Duration(seconds: 4));
    await t.pump(const Duration(seconds: 1));
    expect(result, 'paid');
  });
}
