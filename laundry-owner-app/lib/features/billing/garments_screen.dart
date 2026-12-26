import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../orders/order_data.dart';
import '../orders/order_logic.dart' show statusLabel, newRequestKey;
import '../shared/printing.dart';
import '../shared/store_catalogue.dart';
import '../shared/weight.dart';
import 'garment_logic.dart';
import 'garment_sheet.dart';

final _boardProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, id) async {
  reloadWhenBack(ref);
  return (await ref.watch(apiProvider).get('/admin/bookings/$id/garments')).map;
});

final _invoiceProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, String>((ref, id) async {
  if (!can(ref.watch(roleProvider), Cap.billing)) return const {}; // the front desk's
  reloadWhenBack(ref);
  return asMap((await ref.watch(apiProvider).get('/admin/bookings/$id/invoice')).map['invoice']);
});

/// Every garment of an order with its own tag, price and stage; then the bill, the invoice and payments. Staff
/// without billing see the garments, stages and tags only.
class GarmentsScreen extends ConsumerStatefulWidget {
  const GarmentsScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<GarmentsScreen> createState() => _GarmentsScreenState();
}

class _GarmentsScreenState extends ConsumerState<GarmentsScreen> {
  final _selected = <String>{};
  final _discount = TextEditingController();
  String? _discountOf; // the saved order discount shown in the box
  bool _busy = false;

  String get _path => '/admin/bookings/${widget.id}';
  Api get _api => ref.read(apiProvider);

  @override
  void dispose() {
    _discount.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    ref.invalidate(_invoiceProvider(widget.id));
    try {
      final _ = await ref.refresh(_boardProvider(widget.id).future);
    } catch (_) {/* shown by the page */}
  }

  /// Run one request, say what happened, load again
  Future<bool> _run(Future<ApiResult> Function() fn) async {
    if (_busy) return false;
    setState(() => _busy = true);
    try {
      final r = await fn();
      if (mounted) toast(context, r.message);
      return true;
    } catch (e) {
      if (mounted) toastError(context, e);
      return false;
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        ordersChanged(ref);
        await _reload();
      }
    }
  }

  Future<void> _printTags(List<Map<String, dynamic>> garments, {bool all = false}) async {
    String? reason;
    if (!all && garments.any((g) => toInt(g['tagPrintCount']) > 0)) {
      reason = await askText(context, title: 'Print again?', message: 'These tags were printed before. The reason is recorded.', initial: 'Label damaged', action: 'Print tags');
      if (reason == null) return;
    }
    final size = ref.read(labelSizeProvider);
    String url = '';
    final ok = await _run(() async {
      final r = await _api.post('$_path/tags/print', {
        if (!all) 'garmentIds': [for (final g in garments) g['id']],
        if (size.isNotEmpty) 'size': size,
        'reason': ?reason,
      });
      url = str(r.map['url']);
      return r;
    });
    if (ok && mounted) await openLink(context, url);
  }

  Future<void> _garment(Map<String, dynamic> g, Map<String, dynamic> board, {required bool canPrice, required bool canEdit, required List<String> stages}) async {
    final act = await pickGarmentAct(context, g, canPrice: canPrice, canEdit: canEdit);
    if (act == null || !mounted) return;
    final path = '/admin/garments/${g['id']}';
    switch (act) {
      case GarmentAct.edit:
        final ok = await editGarment(context, g, services: asList(board['services']), canPrice: canPrice, onSave: (body) async {
          if (body.isEmpty) return null;
          final r = await _api.patch(path, body);
          return r.message;
        });
        if (ok) await _reload();
      case GarmentAct.stage:
        await _stage(g, stages);
      case GarmentAct.tag:
        await _printTags([g]);
      case GarmentAct.copy || GarmentAct.duplicate:
        await _run(() => _api.post('$path/clone', {'mode': act == GarmentAct.copy ? 'clone' : 'duplicate', 'count': 1}));
      case GarmentAct.history:
        await showGarmentHistory(context, g);
      case GarmentAct.remove:
        final reason = await askText(context, title: 'Remove ${g['tagNumber']}?', initial: 'Entered by mistake', action: 'Remove', danger: true);
        if (reason != null) await _run(() => _api.delete(path, body: {'reason': reason}));
    }
  }

  Future<void> _stage(Map<String, dynamic> g, List<String> stages) async {
    final to = await pickStage(context, stages, now: str(g['status']), title: 'Move ${g['name']} to');
    if (to != null && to != g['status']) await _run(() => _api.patch('/admin/garments/${g['id']}/status', {'status': to}));
  }

  Future<void> _stageSelected(List<String> stages) async {
    final to = await pickStage(context, stages, title: 'Move ${plural(_selected.length, 'garment')} to');
    if (to == null) return;
    if (await _run(() => _api.patch('$_path/garments/status', {'status': to, 'garmentIds': _selected.toList()})) && mounted) setState(_selected.clear);
  }

  Future<void> _add(Map<String, dynamic> board) async {
    Map<String, dynamic>? item;
    var name = '', price = '', kg = '', pieces = '', service = '', qty = 1;
    final services = {'': 'Default service', for (final s in asList(board['services'])) str(s['id']): str(s['name'])};
    final store = str(asMap(asMap(board['booking'])['location'])['id']);
    final ok = await showFormSheet(
      context,
      title: 'Add garment',
      action: 'Add',
      problem: () => item == null && (name.trim().isEmpty || price.isEmpty) ? 'Choose an item, or enter a name and price.' : (perKg(item) ? weightProblem(kg, price.isEmpty ? '0' : price, 100000) : null),
      fields: (c, set) => [
        OutlinedButton.icon(
          onPressed: () async {
            final i = await pickCatalogueItem(c, storeId: store, title: 'Choose an item');
            if (i != null && c.mounted) set(() => item = i);
          },
          icon: const Icon(Icons.search_rounded),
          label: Text(item == null ? 'Choose from the catalogue' : '${item!['name']} · ${item!['servicePricesOnly'] == true ? 'price by service' : priceText(item, item!['price'])}'),
        ),
        if (item == null) AppField(label: 'Or a custom garment', hint: 'e.g. Silk saree', maxLength: 120, onChanged: (v) => name = v),
        AppDropdown<String>(label: 'Service', value: service, options: services, onChanged: (v) => set(() => service = v ?? '')),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          if (perKg(item)) ...[Expanded(child: AppField(label: 'Weight (kg)', kind: FieldKind.weight, hint: 'e.g. 2.5', onChanged: (v) => kg = v)), const SizedBox(width: 12), Expanded(child: AppField(label: 'Clothes', kind: FieldKind.integer, hint: 'e.g. 9', onChanged: (v) => pieces = v)), const SizedBox(width: 12)],
          Expanded(child: AppField(label: perKg(item) ? 'Price per kg' : 'Price each', kind: FieldKind.number, prefix: currencyPrefix, hint: item == null ? '0' : (item!['servicePricesOnly'] == true ? 'Service price' : 'Store price'), onChanged: (v) => price = v)),
          if (!perKg(item)) ...[const SizedBox(width: 12), Stepper2(value: qty, min: 1, max: 50, onChanged: (v) => set(() => qty = v))],
        ]),
      ],
      onSave: () async => (await _api.post('$_path/garments', {
        'quantity': perKg(item) ? 1 : qty,
        if (perKg(item)) 'kg': toNum(kg),
        if (perKg(item) && toInt(pieces) > 0) 'pieces': toInt(pieces),
        if (service.isNotEmpty) 'serviceId': service,
        if (item != null) 'itemId': item!['id'] else 'name': name.trim(),
        if (price.isNotEmpty) 'price': toNum(price),
      }))
          .message,
    );
    if (ok) await _reload();
  }

  Future<void> _pay(double due) async {
    var amount = due == due.roundToDouble() ? '${due.toInt()}' : due.toStringAsFixed(2), method = 'cash', reference = '';
    // One id per payment, also when it is tried again after a lost answer
    var requestId = newRequestKey(), sent = '';
    final ok = await showFormSheet(
      context,
      title: 'Record payment',
      subtitle: '${rupees(due)} still to pay',
      action: 'Record payment',
      problem: () => toPaise(amount) <= 0 ? 'Enter an amount.' : (method != 'cash' && reference.trim().isEmpty ? 'Enter the transaction reference.' : null),
      fields: (c, set) => [
        AppField(label: 'Amount', initial: amount, kind: FieldKind.number, prefix: currencyPrefix, onChanged: (v) => amount = v),
        Labeled('Paid by', Segmented<String>(value: method, options: const {'cash': 'Cash', 'upi': 'UPI', 'card': 'Card', 'bank': 'Bank'}, onChanged: (v) => set(() => method = v))),
        if (method != 'cash') AppField(label: 'Transaction reference', initial: reference, maxLength: 60, helper: 'At least 4 characters.', onChanged: (v) => reference = v),
      ],
      onSave: () async {
        final what = '${toPaise(amount)} $method ${reference.trim()}';
        if (sent.isNotEmpty && sent != what) requestId = newRequestKey();
        sent = what;
        return (await _api.post('$_path/payments', {'amount': toNum(amount), 'method': method, if (method != 'cash') 'reference': reference.trim(), 'requestId': requestId})).message;
      },
    );
    if (ok && mounted) {
      ordersChanged(ref);
      await _reload();
    }
  }

  Future<void> _cancelInvoice(Map<String, dynamic> invoice, {required bool reissue}) async {
    final reason = await askText(
      context,
      title: reissue ? 'Correct the invoice' : 'Cancel the invoice?',
      message: reissue ? 'This invoice is cancelled and a corrected one is issued with a new number.' : 'It is cancelled without a replacement.',
      action: reissue ? 'Cancel & re-issue' : 'Cancel invoice',
      danger: !reissue,
      min: 3,
    );
    if (reason != null) await _run(() => _api.post('/admin/invoices/${invoice['id']}/cancel', {'reason': reason, 'reissue': reissue}));
  }

  @override
  Widget build(BuildContext context) {
    final role = ref.watch(roleProvider);
    final bills = can(role, Cap.billing);
    final value = ref.watch(_boardProvider(widget.id));
    final b = asMap(value.value?['booking']);
    // Delivered is handover work: workshop staff only get the processing stages
    final stages = garmentStages.keys.where((s) => s != 'delivered' || can(role, Cap.ordersHandover)).toList();
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(bills ? 'Garments & bill' : 'Garments & tags'),
          if (b.isNotEmpty)
            Text('#${b['orderNumber']}${str(b['customerName']).isEmpty ? '' : ' · ${b['customerName']}'}',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ]),
        bottom: _busy ? const PreferredSize(preferredSize: Size.fromHeight(3), child: LinearProgressIndicator(minHeight: 3, color: AppColors.accent)) : null,
      ),
      body: AsyncBody(value: value, onRefresh: _reload, data: (d) => _content(d, role, bills, stages)),
      bottomNavigationBar: _selected.isEmpty
          ? null
          : Container(
              color: AppColors.navy,
              padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
              child: SafeArea(
                top: false,
                child: Row(children: [
                  IconButton(tooltip: 'Clear the selection', onPressed: () => setState(_selected.clear), icon: const Icon(Icons.close_rounded, color: Colors.white)),
                  Expanded(child: Text('${_selected.length} selected', style: context.text.bodyMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                  TextButton.icon(
                    style: TextButton.styleFrom(foregroundColor: Colors.white),
                    onPressed: _busy ? null : () => _printTags(asList(value.value?['garments']).where((g) => _selected.contains(g['id'])).toList()),
                    icon: const Icon(Icons.sell_rounded, size: 18),
                    label: const Text('Tags'),
                  ),
                  const SizedBox(width: 4),
                  FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.accent), onPressed: _busy ? null : () => _stageSelected(stages), child: const Text('Move to…')),
                ]),
              ),
            ),
    );
  }

  Widget _content(Map<String, dynamic> d, String? role, bool bills, List<String> stages) {
    final b = asMap(d['booking']), pay = asMap(d['payment']), preview = asMap(d['preview']);
    final garments = asList(d['garments']), unexpanded = asList(d['unexpanded']);
    final finalized = b['pricingStatus'] == 'finalized';
    final closed = const ['cancelled', 'delivered', 'collected'].contains(b['status']);
    final canPrice = bills && !finalized && !closed;
    final differs = b['verificationStatus'] == 'discrepancy';
    _selected.removeWhere((id) => !garments.any((g) => g['id'] == id));
    if (_discountOf != str(b['discount'])) {
      _discountOf = str(b['discount']);
      _discount.text = toNum(b['discount']) == 0 ? '' : _discountOf!;
    }
    final t = context.text;
    final groups = <String, int>{};
    for (final g in garments) {
      groups[str(g['name'])] = (groups[str(g['name'])] ?? 0) + 1;
    }

    return PageList(children: [
      Wrap(spacing: 6, runSpacing: 6, children: [
        Pill(statusLabel(b['status']), tone: Tone.blue),
        if (str(b['verificationStatus']).isNotEmpty)
          Pill('Count: ${humanize(b['verificationStatus'])}', tone: stateTone(b['verificationStatus']), onTap: () => context.push(Routes.receivingSheet(widget.id))),
        if (bills) ...[
          Pill('Pricing: ${str(b['pricingStatus']).isEmpty ? 'Not started' : humanize(b['pricingStatus'])}', tone: stateTone(b['pricingStatus'] ?? 'pending')),
          Pill(humanize(pay['paymentState']), tone: stateTone(pay['paymentState'])),
        ],
      ]),
      if (differs)
        Banner2('The pieces received differ from the pickup. Approve the difference before finalizing the price.',
            action: 'Open the count', onAction: () => context.push(Routes.receivingSheet(widget.id)).then((_) => _reload())),
      if (unexpanded.isNotEmpty && bills)
        AppCard(
          color: AppColors.blueTint,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Give every piece its own tag', style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            const SizedBox(height: 4),
            Text('Not listed one by one yet: ${unexpanded.map((u) => '${u['name']} (${u['missing']})').join(', ')}.', style: t.bodySmall?.copyWith(height: 1.4)),
            const SizedBox(height: 10),
            FilledButton(onPressed: _busy || closed ? null : () => _run(() => _api.post('$_path/garments/expand')), child: const Text('Split into garments')),
          ]),
        ),

      Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Garments (${garments.length})', style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 15.5)),
            if (groups.isNotEmpty) Text(groups.entries.map((e) => '${e.value} ${e.key}').join(' · '), style: t.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ),
        if (garments.isNotEmpty)
          TextButton(
            onPressed: () => setState(() => _selected.length == garments.length ? _selected.clear() : _selected.addAll(garments.map((g) => str(g['id'])))),
            child: Text(_selected.length == garments.length ? 'Clear' : 'Select all'),
          ),
      ]),
      if (garments.isEmpty && unexpanded.isEmpty)
        const AppCard(child: EmptyState(icon: Icons.checkroom_rounded, title: 'No garments listed yet', message: 'Each garment gets its own tag, price and stage.')),
      for (final g in garments)
        GarmentTile(
          key: ValueKey(g['id']),
          g: g,
          selected: _selected.contains(g['id']),
          selecting: _selected.isNotEmpty,
          showPrice: bills,
          onSelect: () => setState(() => _selected.contains(g['id']) ? _selected.remove(g['id']) : _selected.add(str(g['id']))),
          onTap: () => _garment(g, d, canPrice: canPrice, canEdit: bills, stages: stages),
          // A delivered garment, or a stage this role can't set, is read-only
          onStage: stages.contains(g['status']) && g['status'] != 'delivered' ? () => _stage(g, stages) : null,
        ),
      if (canPrice) OutlinedButton.icon(onPressed: _busy ? null : () => _add(d), icon: const Icon(Icons.add_rounded), label: const Text('Add garment')),
      if (garments.isNotEmpty) PrintButton(label: 'Print all tags', icon: Icons.sell_rounded, size: labelSizeProvider, onPrint: _busy ? null : () => _printTags(garments, all: true)),

      if (!bills)
        const Banner2('Pricing, invoices and payments are handled at the counter.', tone: Tone.blue)
      else ...[
        SectionCard(title: 'Bill', icon: Icons.calculate_outlined, children: [
          if (preview.isEmpty)
            Text('List the garments to see the bill.', style: t.bodyMedium?.copyWith(color: AppColors.muted))
          else ...[
            KeyValue('Garments', rupees(fromPaise(toPaise(preview['subtotal']) + toPaise(preview['itemDiscounts']) - toPaise(preview['extras'])), exact: true)),
            if (toNum(preview['itemDiscounts']) > 0) KeyValue('Item discounts', '− ${rupees(preview['itemDiscounts'], exact: true)}'),
            if (toNum(preview['extras']) > 0) KeyValue('Additional charges', rupees(preview['extras'], exact: true)),
            if (canPrice)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(children: [
                  Expanded(child: Text('Order discount', style: t.bodyMedium?.copyWith(color: AppColors.muted))),
                  SizedBox(width: 120, child: AppField(label: '', controller: _discount, kind: FieldKind.number, prefix: currencyPrefix, hint: '0')),
                ]),
              )
            else if (toNum(b['discount']) > 0)
              KeyValue('Order discount', '− ${rupees(b['discount'], exact: true)}'),
            if (toNum(preview['deliveryFee']) > 0) KeyValue('Pickup & delivery', rupees(preview['deliveryFee'], exact: true)),
            if (toNum(preview['gst']) > 0) KeyValue(taxText('GST'), rupees(preview['gst'], exact: true)),
            if (toPaise(preview['roundOff']) != 0) KeyValue('Round off', rupees(preview['roundOff'], exact: true)),
            const Divider(),
            KeyValue(finalized ? 'Total' : 'Total (preview)', rupees(preview['total'], exact: true), bold: true),
            if (!finalized && toPaise(preview['total']) != toPaise(b['total']))
              Text('The current order total ${rupees(b['total'])} changes when you finalize.', style: t.bodySmall?.copyWith(color: AppColors.amber, fontWeight: FontWeight.w600)),
          ],
          const SizedBox(height: 12),
          if (!finalized)
            BusyButton(
              label: 'Finalize price & invoice',
              icon: Icons.check_circle_outline_rounded,
              busy: _busy,
              onPressed: closed || garments.isEmpty || unexpanded.isNotEmpty || differs
                  ? null
                  : () => _run(() => _api.post('$_path/finalize-pricing', {'orderDiscount': toNum(_discount.text)})),
            )
          else
            OutlinedButton.icon(
              onPressed: _busy || closed
                  ? null
                  : () async {
                      final reason = await askText(context, title: 'Reopen the pricing?', message: 'The current invoice stays until you finalize again.', action: 'Reopen');
                      if (reason != null) await _run(() => _api.post('$_path/reopen-pricing', {'reason': reason}));
                    },
              icon: const Icon(Icons.lock_open_rounded, size: 19),
              label: const Text('Reopen pricing'),
            ),
        ]),
        _invoiceCard(d, role),
        _paymentCard(b, pay, role),
      ],
    ]);
  }

  Widget _invoiceCard(Map<String, dynamic> d, String? role) {
    final t = context.text;
    final v = ref.watch(_invoiceProvider(widget.id));
    final i = v.value ?? const {};
    final p = asMap(i['payment']);
    final revisions = asList(i['revisions']);
    final blocker = str(d['invoiceBlocker']);
    return SectionCard(
      title: 'Invoice',
      icon: Icons.receipt_long_rounded,
      trailing: i.isEmpty ? null : Pill('${humanize(i['status'])}${toInt(i['revision']) > 1 ? ' · rev ${i['revision']}' : ''}', tone: stateTone(i['status'])),
      children: [
        if (v.isLoading && !v.hasValue)
          const Padding(padding: EdgeInsets.all(12), child: Center(child: CircularProgressIndicator()))
        else if (i.isEmpty) ...[
          Text(blocker.isEmpty ? 'No invoice yet.' : blocker, style: t.bodyMedium?.copyWith(color: AppColors.muted)),
          const SizedBox(height: 12),
          FilledButton(onPressed: _busy || blocker.isNotEmpty ? null : () => _run(() => _api.post('$_path/invoice')), child: const Text('Generate invoice')),
        ] else ...[
          KeyValue(str(i['invoiceNumber']), rupees(i['total'], exact: true), bold: true),
          KeyValue('Paid', rupees(p['amountPaid'], exact: true)),
          if (toNum(p['balanceDue']) > 0) KeyValue('Still to pay', rupees(p['balanceDue'], exact: true), color: AppColors.red),
          if (toNum(p['creditDue']) > 0) KeyValue('Owed to the customer', rupees(p['creditDue'], exact: true), color: AppColors.amber),
          const SizedBox(height: 10),
          PrintButton(label: 'View / print', icon: Icons.print_rounded, primary: true, size: paperSizeProvider, onPrint: () => openInvoice(context, ref, str(i['id']))),
          if (i['status'] == 'issued')
            Wrap(spacing: 4, children: [
              TextButton(onPressed: _busy ? null : () => _cancelInvoice(i, reissue: true), child: const Text('Cancel & re-issue')),
              if (role == 'admin') TextButton(style: TextButton.styleFrom(foregroundColor: AppColors.red), onPressed: _busy ? null : () => _cancelInvoice(i, reissue: false), child: const Text('Cancel only')),
            ]),
          if (revisions.length > 1) ...[
            const Divider(),
            const SizedBox(height: 8),
            for (final r in revisions)
              Text('${r['invoiceNumber']} · rev ${r['revision']} · ${humanize(r['status'])} · ${rupees(r['total'])}${str(r['cancelReason']).isEmpty ? '' : ' · ${r['cancelReason']}'}',
                  style: t.bodySmall?.copyWith(color: AppColors.muted, height: 1.6)),
          ],
        ],
      ],
    );
  }

  Widget _paymentCard(Map<String, dynamic> b, Map<String, dynamic> pay, String? role) {
    final t = context.text;
    final due = toNum(pay['balanceDue']), credit = toNum(pay['creditDue']);
    final list = asList(ref.watch(_invoiceProvider(widget.id)).value?['payments']);
    return SectionCard(title: 'Payments', icon: Icons.payments_outlined, children: [
      KeyValue('Order total', rupees(pay['total'], exact: true)),
      KeyValue('Received', rupees(pay['amountPaid'], exact: true)),
      KeyValue('Still to pay', rupees(due, exact: true), bold: true, color: due > 0 ? AppColors.red : AppColors.green),
      if (list.isNotEmpty) ...[
        const Divider(),
        const SizedBox(height: 8),
        for (final p in list)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text(
              '${p['kind'] == 'refund' ? 'Refund' : humanize(p['method'])} ${rupees(p['amount'])} · ${humanize(p['source'])}${str(p['reference']).isEmpty ? '' : ' · ${p['reference']}'}\n${formatDateTime(p['at'])}',
              style: t.bodySmall?.copyWith(color: AppColors.muted, height: 1.4),
            ),
          ),
      ],
      if (due > 0 && b['status'] != 'cancelled') ...[
        const SizedBox(height: 10),
        FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: AppColors.green), onPressed: _busy ? null : () => _pay(due), icon: const Icon(Icons.payments_rounded, size: 19), label: Text('Record payment · ${rupees(due)}')),
      ],
      if (credit > 0) ...[
        const SizedBox(height: 10),
        Banner2('${rupees(credit)} was paid more than the final total.', tone: Tone.blue),
        if (role == 'admin') ...[
          const SizedBox(height: 10),
          OutlinedButton(
            onPressed: _busy
                ? null
                : () async {
                    final note = await askText(context, title: 'Refund ${rupees(credit)} to the wallet?', label: 'Note', initial: 'Price lower after checking the garments', action: 'Refund to wallet');
                    if (note != null) await _run(() => _api.post('$_path/refund-credit', {'note': note}));
                  },
            child: const Text('Refund to wallet'),
          ),
        ],
      ],
    ]);
  }
}
