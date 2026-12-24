import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

const _base = '/admin/payment-gateway';

final paymentGatewayProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get(_base)).map);

/// What each gateway needs, and where the owner finds it
typedef _Spec = ({String name, String help, Map<String, String> config, Map<String, String> secrets});

const _specs = <String, _Spec>{
  'razorpay': (
    name: 'Razorpay',
    help: 'Razorpay Dashboard → Account & Settings → API Keys',
    config: {'keyId': 'Key ID'},
    secrets: {'keySecret': 'Key Secret', 'webhookSecret': 'Webhook Secret'},
  ),
  'stripe': (name: 'Stripe', help: 'Stripe Dashboard → Developers → API keys', config: {}, secrets: {'secretKey': 'Secret key'}),
  'paypal': (name: 'PayPal', help: 'developer.paypal.com → Apps & Credentials', config: {'clientId': 'Client ID'}, secrets: {'clientSecret': 'Secret'}),
  'paytabs': (name: 'PayTabs', help: 'PayTabs Dashboard → Developers → Key management', config: {'profileId': 'Profile ID'}, secrets: {'serverKey': 'Server Key'}),
  'telr': (
    name: 'Telr',
    help: 'Telr Merchant Administration → Integrations',
    config: {'storeId': 'Store ID'},
    secrets: {'authKey': 'Authentication Key', 'apiKey': 'API Key'},
  ),
};

/// Online payments (owner): the business's own account with a gateway of its country. SMS and WhatsApp settings are not here: those are kept
/// by the Super Admin.
class PaymentsScreen extends ConsumerStatefulWidget {
  const PaymentsScreen({super.key});

  @override
  ConsumerState<PaymentsScreen> createState() => _PaymentsScreenState();
}

class _PaymentsScreenState extends ConsumerState<PaymentsScreen> {
  String _open = '';

  /// The gateways of the store's country; a server from before them sends only Razorpay
  List<Map<String, dynamic>> _gateways(Map<String, dynamic> d) {
    final list = asList(d['gateways']).where((g) => _specs.containsKey(g['provider'])).toList();
    return list.isEmpty ? [{...asMap(d['razorpay']), 'provider': 'razorpay', 'old': true}] : list;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Online payments')),
        body: AsyncBody(
          value: ref.watch(paymentGatewayProvider),
          onRefresh: () => ref.refresh(paymentGatewayProvider.future),
          data: (d) {
            final all = _gateways(d);
            final shown = all.where((g) => g['provider'] == _open).firstOrNull ?? all.where((g) => g['inUse'] == true).firstOrNull ?? all.first;
            return _Form(
              key: ValueKey(shown['provider']),
              gateway: shown,
              keySet: d['encryptionKeySet'] == true,
              others: {for (final g in all) str(g['provider']): '${_specs[g['provider']]!.name}${g['inUse'] == true ? ' ✓' : ''}'},
              onPick: (p) => setState(() => _open = p),
            );
          },
        ),
      );
}

class _Form extends ConsumerStatefulWidget {
  const _Form({super.key, required this.gateway, required this.keySet, required this.others, required this.onPick});
  final Map<String, dynamic> gateway;
  final bool keySet;
  final Map<String, String> others; // every gateway of the country, by name
  final ValueChanged<String> onPick;

  @override
  ConsumerState<_Form> createState() => _FormState();
}

class _FormState extends ConsumerState<_Form> {
  late String _env = _inUse;
  String get _provider => str(widget.gateway['provider']);
  _Spec get _spec => _specs[_provider]!;
  String get _path => widget.gateway['old'] == true ? _base : '$_base/$_provider';

  /// Razorpay goes live only after its test keys work; the others check the live keys themselves
  bool get _testFirst => _provider == 'razorpay';
  late final _fields = {
    for (final e in const ['test', 'live'])
      for (final k in [..._spec.config.keys, ..._spec.secrets.keys]) '$e.$k': TextEditingController(),
  };
  bool _busy = false;

  Map<String, dynamic> get _r => widget.gateway;
  String get _inUse => str(_r['environment']) == 'live' ? 'live' : 'test';
  Map<String, dynamic> _of(String env) => asMap(asMap(_r['environments'])[env]);
  String _savedConfig(String env, String k) => str(asMap(_of(env)['config'])[k]);
  Map<String, dynamic> _secret(String env, String k) => asMap(asMap(_of(env)['secrets'])[k]);
  bool _tested(String env) => str(asMap(_r['verified'])[env]).isNotEmpty;
  TextEditingController _c(String k) => _fields['$_env.$k']!;

  bool _typed(String env) =>
      _spec.config.keys.any((k) => _fields['$env.$k']!.text.trim() != _savedConfig(env, k)) || _spec.secrets.keys.any((k) => _fields['$env.$k']!.text.trim().isNotEmpty);
  bool get _dirty => _typed('test') || _typed('live');

  @override
  void initState() {
    super.initState();
    _fill();
  }

  @override
  void didUpdateWidget(_Form old) {
    super.didUpdateWidget(old);
    if (old.gateway != widget.gateway && !_dirtyAgainst(old)) _fill();
  }

  /// Something was typed since [old] was shown and not saved: a refresh must not wipe it
  bool _dirtyAgainst(_Form old) {
    String was(String env, String k) => str(asMap(asMap(asMap(old.gateway['environments'])[env])['config'])[k]);
    return const ['test', 'live'].any((e) =>
        _spec.config.keys.any((k) => _fields['$e.$k']!.text.trim() != was(e, k)) || _spec.secrets.keys.any((k) => _fields['$e.$k']!.text.isNotEmpty));
  }

  void _fill() {
    for (final e in const ['test', 'live']) {
      for (final k in _spec.config.keys) {
        _fields['$e.$k']!.text = _savedConfig(e, k);
      }
      for (final k in _spec.secrets.keys) {
        _fields['$e.$k']!.clear();
      }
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
          for (final k in _spec.secrets.keys) {
            _fields['$e.$k']!.clear();
          }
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
                  if (_spec.config.isNotEmpty) 'config': {for (final k in _spec.config.keys) k: _fields['$e.$k']!.text.trim()},
                  'secrets': {
                    for (final k in _spec.secrets.keys)
                      if (_fields['$e.$k']!.text.trim().isNotEmpty) k: _fields['$e.$k']!.text.trim(),
                  },
                },
          },
        }),
        saved: true,
      );

  Future<void> _goLive() async {
    if (!await confirm(context,
        title: 'Take real payments?', message: 'Your live keys are checked first. If they work, customers pay real money into your ${_spec.name} account from now on.${widget.others.length > 1 ? ' Any other payment gateway is switched off.' : ''}', action: 'Go live')) {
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
        if (widget.others.length > 1) ...[
          Text('These payment gateways work in your country. One is used at a time.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ChipRow(
            value: _provider,
            options: widget.others,
            onChanged: (p) async {
              if (_busy || p == _provider) return;
              if (_dirty && !await confirm(context, title: 'Leave without saving?', message: 'Your changes will be lost.', action: 'Leave', danger: true)) return;
              widget.onPick(p);
            },
          ),
        ],
        Banner2(
          !on
              ? 'These keys are not in use yet. Save your keys, test them, then go live.'
              : _inUse == 'live'
                  ? 'Live: customers pay straight into your ${_spec.name} account.'
                  : 'Test mode: payments are only pretend.',
          tone: on && _inUse == 'live' ? Tone.green : Tone.blue,
          icon: on && _inUse == 'live' ? Icons.check_circle_outline_rounded : Icons.info_outline_rounded,
        ),
        if (!widget.keySet) const Banner2('Saving keys may not work until support finishes setting up your server.'),
        if (error.isNotEmpty) Banner2('Last test: $error', tone: Tone.red, icon: Icons.error_outline_rounded),
        SectionCard(title: 'Your ${_spec.name} keys', subtitle: _spec.help, icon: Icons.key_rounded, children: [
          Segmented(
            value: _env,
            options: {'test': _tested('test') ? 'Test keys ✓' : 'Test keys', 'live': _tested('live') ? 'Live keys ✓' : 'Live keys'},
            onChanged: (v) => setState(() => _env = v),
          ),
          gap,
          for (final e in _spec.config.entries) ...[_field(e.key, e.value, hint: e.key == 'keyId' ? (live ? 'rzp_live_…' : 'rzp_test_…') : null), gap],
          for (final e in _spec.secrets.entries) ...[_field(e.key, e.value, secret: true), gap],
          const SizedBox(height: 4),
          BusyButton(label: _dirty ? 'Save keys' : 'Saved', busy: _busy, onPressed: _dirty ? _save : null),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _busy || _dirty ? null : () => _run((api) => api.post('$_path/test', {'environment': _env})),
            icon: const Icon(Icons.verified_user_outlined, size: 19),
            label: Text(live ? 'Test live keys' : 'Test these keys'),
          ),
        ]),
        if (_testFirst) SectionCard(title: 'Webhook', subtitle: 'So a payment is never missed', icon: Icons.sync_alt_rounded, children: [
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
          BusyButton(label: 'Go live', accent: true, busy: _busy, onPressed: _dirty || (_testFirst && !_tested('test')) ? null : _goLive),
          if (_testFirst && !_tested('test'))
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
