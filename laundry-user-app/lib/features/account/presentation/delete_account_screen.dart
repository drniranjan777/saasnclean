import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/env.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/router/app_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/brand_text.dart';
import '../../../core/utils/format.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/data/auth_models.dart';
import '../../auth/data/auth_repository.dart';
import '../../location/data/location_repository.dart';

final deletionStatusProvider = FutureProvider.autoDispose<DeletionStatus>(
  (ref) => ref.watch(authRepositoryProvider).deletionStatus(),
  retry: (_, _) => null, // the screen has its own Try again
);

/// Delete my account: what is deleted and kept, what must be settled first, then an SMS code to confirm.
class DeleteAccountScreen extends ConsumerStatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  ConsumerState<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends ConsumerState<DeleteAccountScreen> {
  static const _resendAfter = 30; // the backend's cooldown

  final _code = TextEditingController();
  Timer? _timer;
  int _secondsLeft = 0;
  bool _codeSent = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _timer?.cancel();
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } on ApiException catch (e) {
      if (!mounted) return;
      _code.clear();
      setState(() => _error = e.message);
      // Something is open since this page was loaded: show what
      if (e.statusCode == 409) {
        setState(() => _codeSent = false);
        ref.invalidate(deletionStatusProvider);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendCode() => _run(() async {
        await ref.read(authRepositoryProvider).sendDeletionCode();
        if (!mounted) return;
        _timer?.cancel();
        setState(() {
          _codeSent = true;
          _secondsLeft = _resendAfter;
        });
        _timer = Timer.periodic(const Duration(seconds: 1), (t) {
          if (_secondsLeft <= 1) t.cancel();
          if (mounted) setState(() => _secondsLeft--);
        });
      });

  Future<void> _delete() async {
    if (_code.text.length != 4) {
      setState(() => _error = 'Enter the 4-digit code');
      return;
    }
    final messenger = ScaffoldMessenger.of(context);
    final area = ref.read(serviceAreaProvider.notifier);
    final session = ref.read(sessionProvider.notifier);
    await _run(() async {
      await session.deleteAccount(_code.text); // the router then opens the sign-in screen
      await area.clear();
      messenger.showSnackBar(const SnackBar(content: Text('Your account has been deleted')));
    });
  }

  @override
  Widget build(BuildContext context) {
    final status = ref.watch(deletionStatusProvider);
    final text = Theme.of(context).textTheme.branded;
    return Scaffold(
      backgroundColor: AppColors.surfaceMuted,
      appBar: AppBar(title: const Text('Delete account'), backgroundColor: AppColors.surfaceMuted),
      body: status.when(
        skipLoadingOnRefresh: false,
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ApiException.from(e).statusCode == 404
            ? EmptyState(
                icon: Icons.support_agent_outlined,
                title: 'Contact us to delete your account',
                message: ApiException.from(e).message,
                actionLabel: 'Contact us',
                onAction: () => context.push('/help'),
              )
            : ErrorState(error: e, onRetry: () => ref.invalidate(deletionStatusProvider)),
        data: (s) => SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: _codeSent && s.canDelete ? _confirm(text) : _explain(text, s),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _explain(TextTheme text, DeletionStatus s) => [
        Text('This can\'t be undone', style: text.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text('Your ${Env.appName} account and your details are deleted straight away, and you are signed out on every phone.',
            style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
        const SizedBox(height: 16),
        if (!s.canDelete) ...[_blocked(text, s), const SizedBox(height: 12)],
        _Points(
          icon: Icons.delete_outline,
          color: AppColors.error,
          title: 'What is deleted',
          points: [
            'Your name, mobile number, email and login',
            'Saved addresses, cart and favourites',
            'Your reviews and notifications',
            'Your name and number on past orders',
            if (s.membership != null) 'Your ${s.membership} membership, without a refund',
          ],
        ),
        const SizedBox(height: 12),
        const _Points(
          icon: Icons.receipt_long_outlined,
          color: AppColors.secondary,
          title: 'What we keep',
          points: [
            'Past orders and payments, without your name',
            'Issued invoices, with the name, number and address on them, because tax law asks for them',
          ],
        ),
        const SizedBox(height: 12),
        Text('You can sign up again later with the same number, as a new customer.', style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
        if (_error != null) _ErrorText(_error!),
        const SizedBox(height: 20),
        if (s.canDelete) _dangerButton('Continue', _sendCode),
        if (s.canDelete)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('We\'ll text you a code to confirm.', textAlign: TextAlign.center, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
          ),
        TextButton(onPressed: () => context.pop(), child: const Text('Keep my account')),
      ];

  /// What must be settled first, each with where to do it
  Widget _blocked(TextTheme text, DeletionStatus s) {
    String numbers(List<String> orders) => orders.map((o) => '#$o').join(', ');
    Widget row(String title, String message, String action, VoidCallback onTap) => Padding(
          padding: const EdgeInsets.only(top: 12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: text.bodyLarge?.copyWith(fontWeight: FontWeight.w600)),
            Text(message, style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
            TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: onTap, child: Text(action)),
          ]),
        );
    void orders() => context.go(Routes.orders);
    void help() => context.push('/help');
    return AppCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.info_outline, color: AppColors.accentText),
          const SizedBox(width: 10),
          Expanded(child: Text('You can\'t delete it yet', style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
        ]),
        if (s.openOrders.isNotEmpty) row('An order isn\'t finished', '${numbers(s.openOrders)}: wait until it is delivered, or cancel it.', 'My orders', orders),
        if (s.unpaidOrders.isNotEmpty) row('${rupees(s.amountOwed)} is still to be paid', 'For ${numbers(s.unpaidOrders)}.', 'My orders', orders),
        if (s.walletBalance > 0) row('${rupees(s.walletBalance)} is in your wallet', 'Ask us to refund it first, then delete your account.', 'Contact us', help),
      ]),
    );
  }

  List<Widget> _confirm(TextTheme text) {
    return [
      const SizedBox(height: 16),
      Text('Enter the 4-digit code sent to', textAlign: TextAlign.center, style: text.bodyLarge?.copyWith(color: AppColors.textMuted)),
      const SizedBox(height: 6),
      Text(storePhone.label(ref.read(sessionProvider).user?.phone ?? ''), textAlign: TextAlign.center, style: text.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
      const SizedBox(height: 28),
      Center(
        // Typing the last digit doesn't delete: that takes the button
        child: SizedBox(
          width: 200,
          child: TextField(
            controller: _code,
            autofocus: true,
            maxLength: 4,
            textAlign: TextAlign.center,
            keyboardType: TextInputType.number,
            autofillHints: const [AutofillHints.oneTimeCode],
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: text.headlineSmall?.copyWith(fontWeight: FontWeight.w600, letterSpacing: 14),
            decoration: const InputDecoration(counterText: '', hintText: '••••', semanticCounterText: ''),
            onChanged: (value) {
              if (_error != null && value.isNotEmpty) setState(() => _error = null);
            },
          ),
        ),
      ),
      if (_error != null) _ErrorText(_error!),
      const SizedBox(height: 28),
      _dangerButton('Delete my account', _delete),
      const SizedBox(height: 8),
      Center(
        child: _secondsLeft > 0
            ? Padding(
                padding: const EdgeInsets.all(12),
                child: Text('Resend code in 0:${_secondsLeft.toString().padLeft(2, '0')}', style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
              )
            : TextButton(onPressed: _busy ? null : _sendCode, child: const Text('Resend code')),
      ),
      TextButton(onPressed: () => context.pop(), child: const Text('Keep my account')),
      if (kDebugMode)
        Text('Dev build: the backend prints the OTP in its console.', textAlign: TextAlign.center, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
    ];
  }

  Widget _dangerButton(String label, VoidCallback onPressed) => FilledButton(
        style: FilledButton.styleFrom(backgroundColor: AppColors.error),
        onPressed: _busy ? null : onPressed,
        child: _busy
            ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
            : Text(label),
      );
}

class _ErrorText extends StatelessWidget {
  const _ErrorText(this.message);

  final String message;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 14),
        child: Text(message, textAlign: TextAlign.center, style: Theme.of(context).textTheme.branded.bodyMedium?.copyWith(color: AppColors.error)),
      );
}

class _Points extends StatelessWidget {
  const _Points({required this.icon, required this.color, required this.title, required this.points});

  final IconData icon;
  final Color color;
  final String title;
  final List<String> points;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    return AppCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(icon, color: color),
          const SizedBox(width: 10),
          Expanded(child: Text(title, style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
        ]),
        for (final p in points)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('•  ', style: text.bodyMedium),
              Expanded(child: Text(p, style: text.bodyMedium)),
            ]),
          ),
      ]),
    );
  }
}
