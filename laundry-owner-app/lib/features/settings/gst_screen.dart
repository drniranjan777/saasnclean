import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'gst_math.dart';

final gstSettingsProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/admin/gst')).map);

class GstScreen extends ConsumerWidget {
  const GstScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = ref.watch(gstSettingsProvider);
    // The form keeps what was typed, so it is only built again from the server after a save (updated_at changes)
    return value.hasValue
        ? _GstForm(key: ValueKey(str(value.value!['updated_at'])), saved: value.value!)
        : Scaffold(
            appBar: AppBar(title: const Text('GST')),
            body: AsyncBody(value: value, onRefresh: () => ref.refresh(gstSettingsProvider.future), data: (_) => const SizedBox()),
          );
  }
}

class _GstForm extends ConsumerStatefulWidget {
  const _GstForm({super.key, required this.saved});
  final Map<String, dynamic> saved;

  @override
  ConsumerState<_GstForm> createState() => _GstFormState();
}

class _GstFormState extends ConsumerState<_GstForm> {
  static const _keys = ['businessName', 'businessPhone', 'businessAddress', 'gstin', 'gstRate', 'hsnCode'];
  late final _text = {for (final k in _keys) k: TextEditingController(text: _initial(k))};
  late bool _enabled = widget.saved['isEnabled'] != false;
  late bool _inclusive = widget.saved['gstType'] == 'inclusive';
  bool _saving = false;

  String _initial(String k) {
    final v = str(widget.saved[k]);
    if (k == 'gstRate') return v.isEmpty ? '18' : v.replaceFirst(RegExp(r'\.0+$'), '');
    return v.isEmpty && k == 'hsnCode' ? '9971' : v;
  }

  bool get _dirty =>
      _keys.any((k) => _text[k]!.text != _initial(k)) || _enabled != (widget.saved['isEnabled'] != false) || _inclusive != (widget.saved['gstType'] == 'inclusive');

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    FocusScope.of(context).unfocus();
    final gstin = _text['gstin']!.text.trim().toUpperCase();
    final p = gstProblem(rate: _text['gstRate']!.text, gstin: gstin);
    if (p != null) return toast(context, p, error: true);
    setState(() => _saving = true);
    try {
      await ref.read(apiProvider).put('/admin/gst', {
        for (final k in _keys) k: _text[k]!.text.trim(),
        'gstin': gstin,
        'gstRate': toNum(_text['gstRate']!.text),
        'gstType': _inclusive ? 'inclusive' : 'exclusive',
        'isEnabled': _enabled,
        'invoicePrefix': str(widget.saved['invoicePrefix']).isEmpty ? 'INV' : str(widget.saved['invoicePrefix']),
      });
      if (!mounted) return;
      toast(context, 'GST settings saved');
      ref.invalidate(gstSettingsProvider);
      // Stay busy until the saved copy is back: the form is built again from it
      await ref.read(gstSettingsProvider.future);
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    if (mounted) setState(() => _saving = false);
  }

  Widget _field(String key, String label, {String? hint, String? helper, FieldKind kind = FieldKind.text, int lines = 1, int? max, bool caps = false, Widget? suffix}) => AppField(
      label: label, controller: _text[key], hint: hint, helper: helper, kind: kind, maxLines: lines, maxLength: max, caps: caps, suffix: suffix, onChanged: (_) => setState(() {}));

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 14);
    final dirty = _dirty;
    return PopScope(
      canPop: !dirty && !_saving,
      onPopInvokedWithResult: (popped, _) async {
        if (popped || _saving) return;
        final leave = await confirm(context, title: 'Leave without saving?', message: 'Your changes will be lost.', action: 'Leave', danger: true);
        if (leave && context.mounted) Navigator.of(context).pop();
      },
      child: Scaffold(
        appBar: AppBar(title: const Text('GST')),
        bottomNavigationBar: Material(
          color: Colors.white,
          elevation: 8,
          child: SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
              child: BusyButton(label: dirty ? 'Save changes' : 'Saved', busy: _saving, onPressed: dirty ? _save : null),
            ),
          ),
        ),
        body: PageList(children: [
          SectionCard(title: 'Tax', icon: Icons.percent_rounded, children: [
            SwitchRow(
              title: 'Charge GST',
              subtitle: _enabled ? 'GST is worked out on every bill' : 'No tax is added to bills',
              value: _enabled,
              onChanged: (v) => setState(() => _enabled = v),
            ),
            gap,
            Labeled('Your prices', Segmented(value: _inclusive, options: const {false: 'GST added on top', true: 'GST included'}, onChanged: (v) => setState(() => _inclusive = v))),
            gap,
            FieldRow([
              _field('gstRate', 'GST rate', hint: '18', kind: FieldKind.number, suffix: const Icon(Icons.percent_rounded, size: 18, color: AppColors.muted)),
              _field('hsnCode', 'HSN code', hint: '9971', max: 10),
            ]),
            gap,
            _field('gstin', 'GSTIN', hint: '29ABCDE1234F1ZP', max: 15, caps: true),
          ]),
          _example(context),
          SectionCard(title: 'Business details', icon: Icons.storefront_rounded, children: [
            _field('businessName', 'Business name', hint: 'Your business name', max: 255),
            gap,
            _field('businessPhone', 'Business phone', hint: '9876543210', max: 20),
            gap,
            _field('businessAddress', 'Business address', hint: 'Shop No. 5, MG Road, Bangalore 560001', lines: 3),
          ]),
          Banner2('Each store has its own invoice numbers. Set their prefix in Locations.',
              tone: Tone.blue, action: 'Open Locations', onAction: () => context.push(Routes.locations)),
        ]),
      ),
    );
  }

  Widget _example(BuildContext context) {
    const bill = 100000; // ₹1,000 in paise
    final rate = _enabled ? toNum(_text['gstRate']!.text).clamp(0, 100).toDouble() : 0.0;
    final g = gstOn(bill, rate, inclusive: _inclusive);
    final other = gstOn(bill, rate, inclusive: !_inclusive);
    String r(int p) => rupees(fromPaise(p), exact: p % 100 != 0);
    final half = (rate / 2).toStringAsFixed(3).replaceFirst(RegExp(r'\.?0+$'), '');
    return SectionCard(title: 'Example: a ${currencySymbol}1,000 bill', icon: Icons.calculate_outlined, children: [
      if (rate == 0)
        Text('No tax. The customer pays ${currencySymbol}1,000.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted))
      else ...[
        KeyValue(_inclusive ? 'Price before GST' : 'Subtotal', r(g.taxable)),
        KeyValue('CGST ($half%)', r(g.cgst)),
        KeyValue('SGST ($half%)', r(g.sgst)),
        const Padding(padding: EdgeInsets.symmetric(vertical: 4), child: Divider()),
        KeyValue('Customer pays', r(g.total), bold: true),
        const SizedBox(height: 6),
        Text(
          _inclusive
              ? 'With GST added on top, the customer would pay ${r(other.total)}.'
              : 'With GST included, the customer would pay ${r(other.total)} and ${r(other.tax)} of it is GST.',
          style: context.text.bodySmall?.copyWith(color: AppColors.muted),
        ),
      ],
    ]);
  }
}
