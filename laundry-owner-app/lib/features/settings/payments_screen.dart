import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

const _path = '/admin/payment-gateway';

final paymentGatewayProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get(_path)).map);

/// Online payments (owner): the business's own Razorpay account. SMS and WhatsApp settings are not here: those are kept
/// by the Super Admin.
class PaymentsScreen extends ConsumerWidget {
  const PaymentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Online payments')),
        body: AsyncBody(
          value: ref.watch(paymentGatewayProvider),
          onRefresh: () => ref.refresh(paymentGatewayProvider.future),
          data: (d) => _Form(razorpay: asMap(d['razorpay']), keySet: d['encryptionKeySet'] == true),
        ),
      );
}

class _Form extends ConsumerStatefulWidget {
  const _Form({required this.razorpay, required this.keySet});
  final Map<String, dynamic> razorpay;
  final bool keySet;

  @override
  ConsumerState<_Form> createState() => _FormState();
}

class _FormState extends ConsumerState<_Form> {
  late String _env = _inUse;
  final _fields = {
    for (final e in const ['test', 'live'])
      for (final k in const ['keyId', 'keySecret', 'webhookSecret']) '$e.$k': TextEditingController(),
  };
  bool _busy = false;

  Map<String, dynamic> get _r => widget.razorpay;
  String get _inUse => str(_r['environment']) == 'live' ? 'live' : 'test';
  Map<String, dynamic> _of(String env) => asMap(asMap(_r['environments'])[env]);
  String _savedId(String env) => str(asMap(_of(env)['config'])['keyId']);
  Map<String, dynamic> _secret(String env, String k) => asMap(asMap(_of(env)['secrets'])[k]);
  bool _tested(String env) => str(asMap(_r['verified'])[env]).isNotEmpty;
  TextEditingController _c(String k) => _fields['$_env.$k']!;

  bool _typed(String env) =>
      _fields['$env.keyId']!.text.trim() != _savedId(env) || _fields['$env.keySecret']!.text.trim().isNotEmpty || _fields['$env.webhookSecret']!.text.trim().isNotEmpty;
  bool get _dirty => _typed('test') || _typed('live');

  @override
  void initState() {
    super.initState();
    _fill();
  }

  @override
  void didUpdateWidget(_Form old) {
    super.didUpdateWidget(old);
    if (old.razorpay != widget.razorpay && !_dirtyAgainst(old)) _fill();
  }

  /// Something was typed since [old] was shown and not saved: a refresh must not wipe it
  bool _dirtyAgainst(_Form old) {
    String id(String env) => str(asMap(asMap(asMap(old.razorpay['environments'])[env])['config'])['keyId']);
    return const ['test', 'live'].any((e) =>
        _fields['$e.keyId']!.text.trim() != id(e) || _fields['$e.keySecret']!.text.isNotEmpty || _fields['$e.webhookSecret']!.text.isNotEmpty);
  }

  void _fill() {
    for (final e in const ['test', 'live']) {
      _fields['$e.keyId']!.text = _savedId(e);
      _fields['$e.keySecret']!.clear();
      _fields['$e.webhookSecret']!.clear();
    }
  }

  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _run(Future<ApiResult> Function(Api api) call, {bool saved = false}) async {
    FocusScope.of(context).unfocus();
    setState(() => _busy = true);
    try {
      final res = await call(ref.read(apiProvider));
      if (!mounted) return;
      if (saved) {
        for (final e in const ['test', 'live']) {
          _fields['$e.keySecret']!.clear();
          _fields['$e.webhookSecret']!.clear();
        }
      }
      toast(context, res.message);
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    // A failed test is kept by the server too, so show its state either way
    if (mounted) {
      ref.invalidate(paymentGatewayProvider);
      setState(() => _busy = false);
    }
  }

  Future<void> _save() => _run(
        (api) => api.put(_path, {
          'environments': {
            for (final e in const ['test', 'live'])
              if (_typed(e))
                e: {
                  'config': {'keyId': _fields['$e.keyId']!.text.trim()},
                  'secrets': {
                    for (final k in const ['keySecret', 'webhookSecret'])
                      if (_fields['$e.$k']!.text.trim().isNotEmpty) k: _fields['$e.$k']!.text.trim(),
                  },
                },
          },
        }),
        saved: true,
      );

  Future<void> _goLive() async {
    if (!await confirm(context,
        title: 'Take real payments?', message: 'Your live keys are checked first. If they work, customers pay real money into your Razorpay account from now on.', action: 'Go live')) {
      return;
    }
    await _run((api) => api.post('$_path/test', {'environment': 'live', 'enable': true}));
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 14);
    final on = _r['enabled'] == true;
    final live = _env == 'live';
    final error = str(_r['lastError']);
    return PopScope(
      canPop: !_dirty && !_busy,
      onPopInvokedWithResult: (popped, _) async {
        if (popped || _busy) return;
        final leave = await confirm(context, title: 'Leave without saving?', message: 'Your changes will be lost.', action: 'Leave', danger: true);
        if (leave && context.mounted) Navigator.of(context).pop();
      },
      child: PageList(children: [
        Banner2(
          !on
              ? 'These keys are not in use yet. Save your keys, test them, then go live.'
              : _inUse == 'live'
                  ? 'Live: customers pay straight into your Razorpay account.'
                  : 'Test mode: payments are only pretend.',
          tone: on && _inUse == 'live' ? Tone.green : Tone.blue,
          icon: on && _inUse == 'live' ? Icons.check_circle_outline_rounded : Icons.info_outline_rounded,
        ),
        if (!widget.keySet) const Banner2('Saving keys may not work until support finishes setting up your server.'),
        if (error.isNotEmpty) Banner2('Last test: $error', tone: Tone.red, icon: Icons.error_outline_rounded),
        SectionCard(title: 'Your Razorpay keys', subtitle: 'Razorpay Dashboard → Account & Settings → API Keys', icon: Icons.key_rounded, children: [
          Segmented(
            value: _env,
            options: {'test': _tested('test') ? 'Test keys ✓' : 'Test keys', 'live': _tested('live') ? 'Live keys ✓' : 'Live keys'},
            onChanged: (v) => setState(() => _env = v),
          ),
          gap,
          _field('keyId', 'Key ID', hint: live ? 'rzp_live_…' : 'rzp_test_…'),
          gap,
          _field('keySecret', 'Key Secret', secret: true),
          gap,
          _field('webhookSecret', 'Webhook Secret', secret: true),
          const SizedBox(height: 18),
          BusyButton(label: _dirty ? 'Save keys' : 'Saved', busy: _busy, onPressed: _dirty ? _save : null),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _busy || _dirty ? null : () => _run((api) => api.post('$_path/test', {'environment': _env})),
            icon: const Icon(Icons.verified_user_outlined, size: 19),
            label: Text(live ? 'Test live keys' : 'Test these keys'),
          ),
        ]),
        SectionCard(title: 'Webhook', subtitle: 'So a payment is never missed', icon: Icons.sync_alt_rounded, children: [
          Text('In Razorpay Dashboard → Webhooks, add this address with the events payment.captured, order.paid, payment.failed and refund.processed.',
              style: context.text.bodySmall?.copyWith(color: AppColors.muted, height: 1.45)),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: SelectableText(str(_r['webhookUrl']), style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w700))),
            IconButton(
              tooltip: 'Copy the address',
              icon: const Icon(Icons.copy_rounded, size: 20),
              onPressed: () {
                Clipboard.setData(ClipboardData(text: str(_r['webhookUrl'])));
                toast(context, 'Copied');
              },
            ),
          ]),
        ]),
        if (on && _inUse == 'live')
          OutlinedButton(
            onPressed: _busy
                ? null
                : () async {
                    if (await confirm(context,
                        title: 'Switch to test mode?', message: 'Customers can no longer pay real money in the app until you go live again.', action: 'Switch', danger: true)) {
                      await _run((api) => api.put(_path, {'environment': 'test'}));
                    }
                  },
            child: const Text('Switch to test mode'),
          )
        else ...[
          if (!on)
            OutlinedButton(
              onPressed: _busy || _dirty || !_tested('test') ? null : () => _run((api) => api.put(_path, {'enabled': true, 'environment': 'test'})),
              child: const Text('Use test mode in the app'),
            ),
          BusyButton(label: 'Go live', accent: true, busy: _busy, onPressed: _dirty || !_tested('test') ? null : _goLive),
          if (!_tested('test'))
            Text('Test your test keys first; then you can go live.', textAlign: TextAlign.center, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ],
      ]),
    );
  }

  Widget _field(String key, String label, {String? hint, bool secret = false}) {
    final saved = secret && _secret(_env, key)['set'] == true;
    return Labeled(
      label,
      TextField(
        key: ValueKey('$_env.$key'),
        controller: _c(key),
        obscureText: secret,
        autocorrect: false,
        enableSuggestions: false,
        onChanged: (_) => setState(() {}),
        decoration: InputDecoration(
          hintText: secret ? (saved ? 'Saved ${str(_secret(_env, key)['masked'])}' : 'Paste it here') : hint,
          helperText: saved ? 'Leave empty to keep the saved one' : null,
        ),
      ),
    );
  }
}
