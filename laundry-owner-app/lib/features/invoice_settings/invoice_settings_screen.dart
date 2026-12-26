import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../catalogue/price_list_page.dart' show SaveBar;
import 'missing_invoices.dart';
import 'preview_sheet.dart';
import 'settings_logic.dart';

const _show = {
  'logo': 'Logo',
  'customerAddress': 'Customer address',
  'customerPhone': 'Customer mobile',
  'orderSource': 'Order source',
  'pickupDate': 'Pickup date',
  'deliveryDate': 'Delivery date',
  'garmentDetails': 'Garment details (colour, brand, remarks)',
  'serviceType': 'Service type',
  'discount': 'Discount line',
  'paymentHistory': 'Payment history',
  'balance': 'Balance due',
  'paymentQr': 'Payment QR code',
  'signature': 'Signature',
  'seal': 'Seal / stamp',
  'terms': 'Terms & conditions',
  'thankYou': 'Thank-you note',
};
const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/// Invoice & printing settings: for all stores, or what one store does differently. A branch manager changes some of
/// their own store's.
class InvoiceSettingsScreen extends ConsumerStatefulWidget {
  const InvoiceSettingsScreen({super.key});

  @override
  ConsumerState<InvoiceSettingsScreen> createState() => _InvoiceSettingsScreenState();
}

class _InvoiceSettingsScreenState extends ConsumerState<InvoiceSettingsScreen> {
  String _scope = ''; // '' = all stores (the owner's only)
  Map<String, dynamic> _meta = {}; // { defaults, global, override, effective }
  Map<String, dynamic> _saved = {};
  Map<String, dynamic>? _form;
  Object? _error;
  int _turn = 0; // counts loads: an older answer is ignored
  int _fresh = 0; // counts new pages: the text fields start again from the loaded values
  bool _busy = false, _leaving = false;
  String? _uploading;

  bool get _owner => ref.read(sessionProvider).user?.isOwner ?? false;
  bool get _global => _owner && _scope.isEmpty;
  bool get _dirty => _form != null && diffSettings(_form!, _saved).isNotEmpty;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// [quiet]: after a save, keep the page where it is
  Future<void> _load({bool quiet = false}) async {
    final turn = ++_turn;
    setState(() {
      _error = null;
      if (!quiet) _form = null;
    });
    try {
      final r = (await ref.read(apiProvider).get('/admin/invoice-settings', query: {'locationId': _scope})).map;
      if (!mounted || turn != _turn) return;
      setState(() {
        if (!quiet) _fresh++;
        _meta = r;
        _saved = _form = asMap(r['effective']);
      });
    } catch (e) {
      if (mounted && turn == _turn) setState(() => _error = e);
    }
  }

  void _set(String path, Object? v) => setState(() => _form = setPath(_form!, path, v));
  bool _can(String path) => !_busy && (_owner || managerKeys.contains(path));
  bool _own(String path) => !_global && getPath(asMap(_meta['override']), path) != null;
  String _label(String path, String title) => _own(path) ? '$title · set for this store' : title;

  Future<bool> _discard() async =>
      !_dirty || await confirm(context, title: 'Discard your changes?', message: 'They haven\'t been saved.', action: 'Discard', danger: true);

  Future<void> _pickScope(String id) async {
    if (id == _scope || _busy || !await _discard() || !mounted) return;
    setState(() => _scope = id);
    await _load();
  }

  Future<void> _save() async {
    final form = _form!;
    final problem = settingsProblem(form);
    if (problem != null) return toast(context, problem, error: true);
    final global = mergeSettings(asMap(_meta['defaults']), asMap(_meta['global']));
    await _put({'settings': _global ? form : diffSettings(form, global)});
  }

  Future<void> _reset() async {
    final ok = await confirm(
      context,
      title: _global ? 'Restore the defaults?' : 'Use the all-stores settings?',
      message: _global ? 'Every setting for all stores goes back to the default. What single stores do differently stays.' : 'What this store does differently is removed.',
      action: 'Restore',
      danger: true,
    );
    if (ok && mounted) await _put({'reset': true}, quiet: false);
  }

  Future<void> _put(Map<String, dynamic> body, {bool quiet = true}) async {
    setState(() => _busy = true);
    try {
      final res = await ref.read(apiProvider).put('/admin/invoice-settings', {if (_scope.isNotEmpty) 'locationId': _scope, ...body});
      if (!mounted) return;
      toast(context, res.message);
      await _load(quiet: quiet);
    } catch (e) {
      if (mounted) toastError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _upload(String kind) async {
    try {
      final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1200, maxHeight: 1200);
      if (file == null || !mounted) return;
      final bytes = await file.readAsBytes();
      if (!mounted) return;
      if (bytes.length > 2 * 1024 * 1024) return toast(context, 'Use an image under 2 MB', error: true);
      final image = imageDataUrl(bytes);
      if (image == null) return toast(context, 'Use a PNG, JPG or WebP image', error: true);
      final turn = _turn;
      setState(() => _uploading = kind);
      final res = await ref.read(apiProvider).post('/admin/invoice-settings/upload', {'kind': kind, 'image': image});
      if (!mounted || turn != _turn || _form == null) return;
      _set('${kind}Url', res.map['url']);
      toast(context, 'Uploaded. Save to use it.');
    } on ApiException catch (e) {
      if (mounted) toastError(context, e);
    } catch (_) {
      if (mounted) toast(context, "Couldn't open your photos", error: true);
    } finally {
      if (mounted) setState(() => _uploading = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final form = _form;
    final stores = ref.watch(storesProvider).value ?? const [];
    final store = _owner ? str(stores.where((s) => s['id'] == _scope).firstOrNull?['name']) : ref.watch(storeNameProvider);
    return PopScope(
      canPop: _leaving || (!_dirty && !_busy),
      onPopInvokedWithResult: (done, _) async {
        if (done || _busy || !await _discard() || !mounted) return;
        setState(() => _leaving = true);
        WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? Navigator.pop(this.context) : null);
      },
      child: Scaffold(
        appBar: AppBar(title: const Text('Invoice & printing'), actions: [
          IconButton(
            tooltip: 'Preview',
            onPressed: form == null
                ? null
                : () => showSheetWidget<void>(context, PreviewSheet(form: form, storeName: store.isEmpty ? 'Main Store' : store, locationId: _scope.isEmpty ? null : _scope)),
            icon: const Icon(Icons.visibility_outlined),
          ),
          PopupMenuButton<void>(
            tooltip: 'More',
            enabled: form != null && !_busy,
            itemBuilder: (_) => [PopupMenuItem(onTap: _reset, child: Text(_global ? 'Restore defaults' : 'Use the all-stores settings'))],
          ),
        ]),
        body: Column(children: [
          if (_owner && stores.isNotEmpty)
            Container(
              color: AppColors.surface,
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: ChipRow<String>(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                value: _scope,
                options: {'': 'All stores', for (final s in stores) str(s['id']): str(s['name'])},
                onChanged: _pickScope,
              ),
            ),
          Expanded(
            child: form == null
                ? (_error == null
                    ? const SkeletonList(height: 180, count: 4)
                    : Center(
                        child: SingleChildScrollView(
                          child: EmptyState(icon: Icons.cloud_off_rounded, title: "Couldn't load the settings", message: ApiException.from(_error!).message, action: 'Try again', onAction: _load),
                        ),
                      ))
                : KeyedSubtree(key: ValueKey(_fresh), child: _page(form, store)),
          ),
        ]),
        bottomNavigationBar: form == null
            ? null
            : SaveBar(note: _dirty ? 'You have unsaved changes' : 'Nothing changed yet', label: 'Save', busy: _busy, onSave: _dirty && _uploading == null ? _save : null),
      ),
    );
  }

  Widget _page(Map<String, dynamic> form, String store) {
    final about = !_owner
        ? 'For $store. You can change its contact details, texts, paper and label size.'
        : _global
            ? 'For every store. New invoices and tags use these; issued invoices keep the details they were issued with.'
            : 'What $store does differently. Everything else follows the all-stores settings.';
    final sections = [
      Banner2(about, tone: Tone.blue),
      SectionCard(title: 'Business details', icon: Icons.storefront_outlined, subtitle: taxText('At the top of the invoice. Blank: the store\'s own address, phone and GSTIN.'), children: _gaps([
        _text('companyName', 'Company / brand name', max: 120),
        _text('legalName', 'Legal name', max: 160),
        _text('address', 'Address', lines: 2, max: 400),
        _text('phone', 'Phone', max: 40),
        _text('email', 'Email', max: 120, kind: FieldKind.email),
        _text('website', 'Website', max: 120),
        _text('gstin', storeTax.id, max: 15, caps: true, hint: taxText('From the store or GST settings when blank')),
      ])),
      SectionCard(title: 'Logo, signature and seal', icon: Icons.image_outlined, subtitle: 'PNG or JPG under 2 MB', children: [
        for (final k in const ['logo', 'signature', 'seal']) _picture(k),
      ]),
      SectionCard(title: 'Payment QR code', icon: Icons.qr_code_2_rounded, subtitle: 'Your own QR code from Google Pay, PhonePe, Paytm or your bank. Customers scan it on the invoice and pay you directly. It is printed while something is left to pay.', children: [
        _picture('paymentQr', title: 'QR code', size: 84),
        const SizedBox(height: 8),
        _text('paymentId', storeTax.split ? 'UPI ID' : 'Payment ID or phone', max: 80, hint: storeTax.split ? 'yourshop@bank' : null, helper: 'Printed under the code'),
        const SizedBox(height: 10),
        Text('Use a square picture of only the code, cut close to its edges. After saving, scan it on a sample invoice and check the name it shows.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
      ]),
      SectionCard(title: 'Invoice format', icon: Icons.description_outlined, children: [
        ..._gaps([
          _text('invoiceTitle', 'Title', max: 60),
          _choice('paperSize', 'Paper', const {'a4': 'A4', 'a5': 'A5', '80mm': 'Thermal 80 mm', '58mm': 'Thermal 58 mm'}),
          if (_form?['language'] != null) _choice('language', 'Invoice language', const {'ar': 'Arabic', 'en': 'English'}),
          _choice('template', 'Template (A4 / A5)', const {'standard': 'Standard', 'compact': 'Compact'}),
          _choice('dateFormat', 'Date format', const {'DD MMM YYYY': '24 Dec 2026', 'DD/MM/YYYY': '24/12/2026', 'YYYY-MM-DD': '2026-12-24'}),
          _choice('financialYearStartMonth', 'Financial year starts in', {for (var i = 0; i < 12; i++) i + 1: _months[i]}),
        ]),
        const SizedBox(height: 8),
        _number('copies', 'Copies', 1, 5),
        _number('fontSize', 'Font size', 8, 18, unit: ' px'),
        _number('marginMm', 'Margin', 0, 30, unit: ' mm'),
        _switch('roundOff', 'Round new bills to the rupee'),
      ]),
      SectionCard(title: 'Texts', icon: Icons.notes_rounded, children: _gaps([
        _text('header', 'Header note', lines: 2, max: 300),
        _text('footer', 'Footer', lines: 2, max: 300),
        _text('terms', 'Terms & conditions', lines: 4, max: 1500),
        _text('instructions', 'Care / collection instructions', lines: 2, max: 500),
        _text('thankYou', 'Thank-you message', lines: 2, max: 200),
      ])),
      SectionCard(title: 'Show on the invoice', icon: Icons.checklist_rounded, subtitle: taxText('Invoice number and date, GSTIN (when GST applies), taxes and totals are always printed.'), children: [
        for (final e in _show.entries) _switch('show.${e.key}', e.value),
      ]),
      SectionCard(title: 'Garment tags', icon: Icons.sell_outlined, children: [
        ..._gaps([
          _text('tag.brand', 'Brand code', max: 8, caps: true),
          _text('tag.format', 'Tag number format', max: 60, caps: true, helper: 'Must include {ORDER} and {SEQ}; {BRAND} and {BRANCH} are optional. Changes new garments only.'),
          _choice('tag.labelSize', 'Label size', const {'50x25': '50 × 25 mm', '50x30': '50 × 30 mm', '40x25': '40 × 25 mm', 'a4': 'A4 sheet (3 × 8)'}),
        ]),
        const SizedBox(height: 8),
        _number('tag.offsetXmm', 'Move print sideways', -10, 10, step: 0.5, unit: ' mm'),
        _number('tag.offsetYmm', 'Move print up or down', -10, 10, step: 0.5, unit: ' mm'),
        _switch('tag.showDeliveryDate', 'Delivery date'),
        _switch('tag.showCustomerRef', 'Customer reference'),
        _switch('tag.showRemarks', 'Remarks'),
      ]),
      SectionCard(title: 'Branch receiving', icon: Icons.inventory_2_outlined, children: [
        _switch('receiving.requireDiscrepancyApproval', 'A manager or the owner must approve count differences before billing'),
      ]),
      const MissingInvoices(),
    ];
    // Not a lazy list: the text fields keep what was typed when scrolled away
    return SingleChildScrollView(
      padding: pagePad,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final s in sections) Padding(padding: const EdgeInsets.only(bottom: 14), child: s)]),
        ),
      ),
    );
  }

  List<Widget> _gaps(List<Widget> fields) => [for (final (i, f) in fields.indexed) Padding(padding: EdgeInsets.only(top: i == 0 ? 0 : 14), child: f)];

  Widget _text(String path, String title, {int lines = 1, int? max, bool caps = false, String? hint, String? helper, FieldKind kind = FieldKind.text}) => AppField(
        label: _label(path, title),
        initial: str(getPath(_form!, path)),
        maxLines: lines,
        maxLength: max,
        caps: caps,
        hint: hint,
        helper: helper,
        kind: kind,
        enabled: _can(path),
        onChanged: (v) => _set(path, v),
      );

  Widget _choice<T>(String path, String title, Map<T, String> options) => AppDropdown<T>(
        label: _label(path, title),
        value: getPath(_form!, path) as T?,
        options: options,
        enabled: _can(path),
        onChanged: (v) => v == null ? null : _set(path, v),
      );

  Widget _switch(String path, String title) =>
      SwitchRow(title: title, subtitle: _own(path) ? 'Set for this store' : null, value: getPath(_form!, path) == true, onChanged: _can(path) ? (v) => _set(path, v) : null);

  Widget _number(String path, String title, num min, num max, {num step = 1, String unit = ''}) {
    final v = toNum(getPath(_form!, path));
    String say(num n) => n == n.roundToDouble() ? '${n.round()}' : '$n';
    Widget button(IconData icon, String tip, num to) => IconButton(
          tooltip: tip,
          onPressed: _can(path) && to >= min && to <= max ? () => _set(path, to == to.roundToDouble() ? to.round() : to) : null,
          icon: Icon(icon, size: 20),
          color: AppColors.blue,
        );
    return Row(children: [
      Expanded(child: Text(_label(path, title), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
      button(Icons.remove_rounded, '$title: less', v - step),
      ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 56),
        child: Text('${say(v)}$unit', textAlign: TextAlign.center, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
      ),
      button(Icons.add_rounded, '$title: more', v + step),
    ]);
  }

  Widget _picture(String kind, {String? title, double size = 56}) {
    final path = '${kind}Url';
    final url = mediaUrl(getPath(_form!, path));
    final can = _can(path) && _uploading == null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        Container(
          width: 84,
          height: size,
          padding: const EdgeInsets.all(5),
          alignment: Alignment.center,
          decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
          child: _uploading == kind
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4))
              : url == null
                  ? Text('None', style: context.text.bodySmall?.copyWith(color: AppColors.muted))
                  : Image.network(url, fit: BoxFit.contain, errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined, color: AppColors.muted)),
        ),
        const SizedBox(width: 12),
        Expanded(child: Text(_label(path, title ?? humanize(kind)), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
        TextButton(onPressed: can ? () => _upload(kind) : null, child: Text(url == null ? 'Upload' : 'Change')),
        if (url != null)
          IconButton(tooltip: title == null ? 'Remove the $kind' : 'Remove the QR code', onPressed: can ? () => _set(path, '') : null, icon: const Icon(Icons.delete_outline_rounded, size: 21), color: AppColors.red),
      ]),
    );
  }
}
