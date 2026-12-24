import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/subscription.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// Opens Razorpay for an order; the ids to verify, or null when it was closed without paying. Replaced in tests.
typedef PayWithRazorpay = Future<Map<String, String>?> Function(Map<String, dynamic> order, {required String description, String? email});

final razorpayProvider = Provider<PayWithRazorpay>((ref) => _pay);

Future<Map<String, String>?> _pay(Map<String, dynamic> order, {required String description, String? email}) {
  if (kIsWeb || (defaultTargetPlatform != TargetPlatform.android && defaultTargetPlatform != TargetPlatform.iOS)) {
    throw ApiException('Pay from the app on a phone, or from the panel on a computer.');
  }
  final done = Completer<Map<String, String>?>();
  final razorpay = Razorpay();
  razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse r) {
    if (!done.isCompleted) done.complete({'razorpayOrderId': r.orderId ?? str(order['orderId']), 'razorpayPaymentId': r.paymentId ?? '', 'razorpaySignature': r.signature ?? ''});
  });
  razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse r) {
    if (done.isCompleted) return;
    if (r.code == Razorpay.PAYMENT_CANCELLED) return done.complete(null);
    done.completeError(ApiException('The payment failed. Please try again.'));
  });
  razorpay.open({
    'key': order['key'],
    'order_id': order['orderId'],
    'amount': order['amount'],
    'currency': order['currency'],
    'name': 'NClean POS',
    'description': description,
    'prefill': {'email': ?email},
    'theme': {'color': '#062C5A'},
  });
  return done.future.whenComplete(razorpay.clear);
}

class SubscriptionScreen extends StatelessWidget {
  const SubscriptionScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Your subscription')), body: const SubscriptionView());
}

/// In place of the whole app once the subscription has ended: the owner renews, everyone else is told who can.
class LockScreen extends ConsumerWidget {
  const LockScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(
          title: const Text('NClean POS'),
          actions: [TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: const Text('Sign out'))],
        ),
        body: ref.watch(sessionProvider).user?.isOwner ?? false
            ? const SubscriptionView()
            : const EmptyState(
                icon: Icons.lock_outline_rounded,
                title: "The store's subscription has ended",
                message: 'Please ask the owner to renew it. Your orders and customers are safe, and everything opens again as soon as it is renewed.',
              ),
      );
}

/// Until when it runs, Monthly or Yearly, and what was paid. Messages stand on the page itself: the lock screen has
/// nothing above it to show them on.
class SubscriptionView extends ConsumerStatefulWidget {
  const SubscriptionView({super.key});

  @override
  ConsumerState<SubscriptionView> createState() => _SubscriptionViewState();
}

class _SubscriptionViewState extends ConsumerState<SubscriptionView> {
  String _busy = '';
  bool _unconfirmed = false; // paid, but the server hasn't said so yet
  (String, Tone)? _note;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(subscriptionProvider.notifier).load());
  }

  Future<void> _run(String what, Future<String?> Function() work) async {
    setState(() {
      _busy = what;
      _note = null;
    });
    (String, Tone)? note;
    try {
      final message = await work();
      if (message != null) note = (message, Tone.green);
    } catch (e) {
      note = (ApiException.from(e).message, Tone.red);
    }
    if (mounted) {
      setState(() {
        _busy = '';
        _note = note;
      });
    }
  }

  Future<void> _renew(Map<String, dynamic> plan) => _run(str(plan['period']), () async {
        final c = ref.read(subscriptionProvider.notifier);
        final order = await c.order(str(plan['period']));
        final ids = await ref.read(razorpayProvider)(order, description: '${plan['label']} subscription', email: ref.read(sessionProvider).user?.email);
        if (ids == null) return null;
        if (mounted) setState(() => _unconfirmed = true);
        final message = await c.verify(ids);
        _unconfirmed = false;
        return message;
      });

  Future<void> _check() => _run('check', () async {
        final message = await ref.read(subscriptionProvider.notifier).recheck();
        if (ref.read(subscriptionProvider)?.locked == false) _unconfirmed = false;
        return message;
      });

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(subscriptionProvider);
    if (s == null) return const SkeletonList();
    final ends = s.endsOn.isEmpty ? '' : formatDate(s.endsOn);
    final yearly = s.plans.where((p) => p['period'] == 'yearly').firstOrNull;
    final monthly = s.plans.where((p) => p['period'] == 'monthly').firstOrNull;
    final saving = yearly == null || monthly == null || yearly['currency'] != monthly['currency'] || toNum(monthly['price']) <= 0
        ? 0
        : ((1 - toNum(yearly['price']) / (toNum(monthly['price']) * 12)) * 100).round();

    return PageList(children: [
      if (s.locked)
        Banner2(
          'Your subscription has ended${ends.isEmpty ? '' : ' (on $ends)'}. Choose a plan to continue: everything opens again as soon as the payment is done. Your orders, customers and settings are all safe.',
          tone: Tone.red,
          icon: Icons.lock_outline_rounded,
        )
      else
        Banner2(
          switch (s.status) {
            'trial' => 'Free trial, until $ends',
            'active' => 'Active, until $ends',
            _ => 'There is nothing to renew right now.',
          },
          tone: s.warn ? Tone.amber : Tone.green,
          icon: s.warn ? Icons.schedule_rounded : Icons.check_circle_outline_rounded,
        ),
      if (_unconfirmed)
        Banner2("Your payment is being confirmed. Please don't pay again: check in a minute.", action: 'Check payment', onAction: _busy.isEmpty ? _check : null),
      if (_note case (final text, final tone)) Banner2(text, tone: tone),
      if (s.status != 'off') ...[
        if (s.plans.isEmpty && s.json.containsKey('plans')) const Banner2('No plans are on sale right now. Please contact support to renew.'),
        for (final p in s.plans)
          SectionCard(
            title: str(p['label']),
            subtitle: p['period'] == 'yearly' && saving > 0 ? 'Save $saving%' : null,
            icon: p['period'] == 'yearly' ? Icons.event_available_rounded : Icons.calendar_month_rounded,
            children: [
              Text('${money(p['price'], str(p['symbol']))} for one ${p['period'] == 'yearly' ? 'year' : 'month'}',
                  style: context.text.titleLarge?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              if (toNum(p['taxPercent']) > 0) ...[
                const SizedBox(height: 4),
                Text('Plus ${money(p['taxPercent'], '')}% ${str(p['taxName'])}: you pay ${money(p['total'], str(p['symbol']))}', style: context.text.bodyMedium),
              ],
              if (str(p['description']).isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(str(p['description']), style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
              ],
              const SizedBox(height: 14),
              BusyButton(
                label: s.status == 'active' ? 'Renew' : 'Choose and pay',
                busy: _busy == p['period'],
                accent: p['period'] == 'yearly',
                onPressed: s.canPayOnline && _busy.isEmpty ? () => _renew(p) : null,
              ),
            ],
          ),
        if (s.plans.isNotEmpty && !s.canPayOnline) const Banner2('Online payment is not set up yet. Please contact support to renew.'),
        if (!s.locked)
          Text('Renewing early loses nothing: the new time is added after your current end date.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        if (!_unconfirmed) TextButton(onPressed: _busy.isEmpty ? _check : null, child: const Text('I have paid, check again')),
      ],
      if (s.payments.isNotEmpty)
        SectionCard(title: 'Your payments', icon: Icons.receipt_long_rounded, children: [
          for (final p in s.payments)
            KeyValue('${formatDate(p['paidAt'])} · ${p['label']}', '${money(p['amount'], str(p['symbol']))} · until ${formatDate(p['to'])}'),
        ]),
    ]);
  }
}

/// On Home in the last 7 days (staff: the last 3)
class SubscriptionWarning extends ConsumerWidget {
  const SubscriptionWarning({super.key, required this.onRenew});
  final VoidCallback onRenew;

  static bool shows(StoreSubscription? s, {required bool owner}) => s != null && s.warn && !s.locked && (owner || s.daysLeft <= 3);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(subscriptionProvider);
    final owner = ref.watch(sessionProvider).user?.isOwner ?? false;
    if (!shows(s, owner: owner)) return const SizedBox.shrink();
    return Banner2(
      '${s!.warning} ${owner ? 'Renew it so the app keeps working.' : 'Please remind the owner to renew it.'}',
      tone: s.daysLeft <= 2 ? Tone.red : Tone.amber,
      icon: Icons.warning_amber_rounded,
      action: owner ? 'Renew now' : null,
      onAction: owner ? onRenew : null,
    );
  }
}
