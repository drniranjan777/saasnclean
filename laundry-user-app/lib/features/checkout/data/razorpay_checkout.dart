import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import '../../../core/config/env.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import 'checkout_repository.dart';

/// Opens Razorpay Checkout (Android / iOS) for an order the backend created, and completes with the
/// ids /bookings/:id/verify-payment needs. Throws [ApiException] when the payment fails or is cancelled.
class RazorpayCheckout {
  static bool get isSupported => !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  Future<({String orderId, String paymentId, String signature})> pay(
    RazorpayOrder order, {
    required String description,
    String? name,
    String? phone,
    String? email,
  }) {
    if (!isSupported) {
      return Future.error(ApiException('Online payment works in ${Env.appName} app on your phone.'));
    }
    final completer = Completer<({String orderId, String paymentId, String signature})>();
    final razorpay = Razorpay();

    razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse r) {
      if (!completer.isCompleted) {
        completer.complete((orderId: r.orderId ?? order.orderId, paymentId: r.paymentId ?? '', signature: r.signature ?? ''));
      }
    });
    razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse r) {
      if (completer.isCompleted) return;
      completer.completeError(ApiException(r.code == Razorpay.PAYMENT_CANCELLED
          ? 'Payment cancelled.'
          : 'Payment failed${(r.message ?? '').isEmpty ? '' : ': ${r.message}'}'));
    });
    razorpay.on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse _) {
      // Wallet apps finish the payment themselves; Razorpay then reports success or error
    });

    razorpay.open({
      'key': order.key,
      'order_id': order.orderId,
      'amount': order.amountPaise,
      'currency': order.currency,
      'name': Env.appName,
      'description': description,
      'prefill': {'contact': ?phone, 'email': ?email, 'name': ?name},
      'theme': {'color': '#${(AppColors.secondary.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}'},
    });

    return completer.future.whenComplete(razorpay.clear);
  }
}
