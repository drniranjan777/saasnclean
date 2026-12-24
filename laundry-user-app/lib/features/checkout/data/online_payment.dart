import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/config/env.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../auth/application/session_controller.dart';
import '../../onboarding/data/onboarding_repository.dart';
import 'checkout_repository.dart';
import 'razorpay_checkout.dart';

/// Ids to verify a Razorpay payment with; the other gateways are checked by the server itself.
typedef RazorpayResult = ({String orderId, String paymentId, String signature});

/// Why the customer can't pay online here now, or null when they can.
final onlinePaymentProblemProvider = Provider<String?>((ref) {
  final config = ref.watch(appConfigProvider);
  if (config != null && !config.onlinePayment) return 'Not available right now';
  final razorpay = (config?.gateway ?? 'razorpay') == 'razorpay';
  return razorpay && !RazorpayCheckout.isSupported ? 'Available in ${Env.appName} app on your phone' : null;
});

/// Takes an online payment with the gateway the store uses. Razorpay opens inside the app and its answer goes to
/// [verify]; the others open their own page in the browser, and the server tells when it was paid.
/// Throws [ApiException] when it isn't paid.
Future<void> payOnline(
  BuildContext context,
  WidgetRef ref,
  RazorpayOrder payment, {
  required String description,
  required Future<void> Function(RazorpayResult result) verify,
}) async {
  final checkoutId = payment.checkoutId;
  if (checkoutId == null) {
    final user = ref.read(sessionProvider).user;
    return verify(await RazorpayCheckout().pay(payment, description: description, name: user?.name, phone: user?.phone, email: user?.email));
  }
  final uri = Uri.tryParse(payment.checkoutUrl ?? '');
  if (uri == null || !uri.isScheme('https')) throw ApiException("The payment page couldn't be opened.");
  Future<bool> open() async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }

  if (!await open()) throw ApiException("The payment page couldn't be opened on this phone.");
  if (!context.mounted) throw ApiException(_unsure);
  final state = await showDialog<String>(
    context: context,
    barrierDismissible: false,
    builder: (_) => PaymentWaitDialog(status: () => ref.read(checkoutRepositoryProvider).checkoutStatus(checkoutId), openAgain: open),
  );
  if (state == 'paid') return;
  throw ApiException(state == 'failed' || state == 'expired' ? 'The payment was not completed.' : _unsure);
}

const _unsure = 'Your payment is not confirmed yet. If you paid, it shows in the app in a few minutes: please don\'t pay again.';

/// While the customer pays in the browser: asks the server every few seconds, and at once when they come back.
class PaymentWaitDialog extends StatefulWidget {
  const PaymentWaitDialog({super.key, required this.status, required this.openAgain});
  final Future<String> Function() status;
  final Future<bool> Function() openAgain;

  @override
  State<PaymentWaitDialog> createState() => _PaymentWaitDialogState();
}

class _PaymentWaitDialogState extends State<PaymentWaitDialog> {
  late final AppLifecycleListener _life;
  late final Timer _timer;
  bool _asking = false;
  String _last = 'open';

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 4), (_) => _ask());
    _life = AppLifecycleListener(onResume: _ask);
  }

  @override
  void dispose() {
    _timer.cancel();
    _life.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    if (_asking) return;
    _asking = true;
    try {
      _last = await widget.status();
    } catch (_) {
      // No connection for a moment: asked again soon
    }
    _asking = false;
    if (!mounted) return;
    // A failed card can still be followed by another on the same page, so only a final answer closes this
    if (_last == 'paid' || _last == 'expired' || _last == 'review') {
      _timer.cancel();
      Navigator.of(context).pop(_last);
    } else {
      setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        child: AlertDialog(
          title: const Text('Complete your payment'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: CircularProgressIndicator(color: AppColors.secondary)),
            const SizedBox(height: 8),
            Text(
              _last == 'failed'
                  ? 'The last try didn\'t go through. You can try again on the payment page.'
                  : 'Pay on the page that opened in your browser, then come back here.',
              textAlign: TextAlign.center,
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.of(context).pop(_last), child: const Text('Close')),
            TextButton(onPressed: widget.openAgain, child: const Text('Open the page again')),
          ],
        ),
      );
}
