import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/primary_button.dart';
import '../data/driver_order.dart';
import '../data/order_actions.dart';
import '../data/partner_billing.dart';

void _toast(BuildContext context, String message) => ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(message)));

/// The buttons for what the driver does next with this order.
class OrderActionsPanel extends ConsumerWidget {
  const OrderActionsPanel({super.key, required this.order});

  final DriverOrder order;

  Future<void> _simple(BuildContext context, WidgetRef ref, {required String title, required String body, required String status, required String done}) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(96, 44)),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    try {
      await ref.read(orderActionsProvider).setStatus(order.id, status);
      if (context.mounted) _toast(context, done);
    } on ApiException catch (e) {
      if (context.mounted) _toast(context, e.message);
    }
  }

  void _sheet(BuildContext context, Widget child) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.white,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
        builder: (_) => Padding(padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom), child: child),
      );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
    Widget two(String failLabel, VoidCallback onFail, String okLabel, VoidCallback onOk) => Row(children: [
          Expanded(
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: AppColors.error, side: const BorderSide(color: AppColors.error)),
              onPressed: onFail,
              child: Text(failLabel),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(child: FilledButton(onPressed: onOk, child: Text(okLabel))),
        ]);

    final Widget content;
    if (order.atPickup) {
      content = two(
        "Couldn't pick up",
        () => _sheet(context, FailedSheet(order: order, reasons: pickupFailureReasons, title: "Couldn't pick up")),
        'Picked up',
        () => _sheet(context, PickedUpSheet(order: order)),
      );
    } else if (order.status == 'picked_up') {
      // Until the handover the partner can still correct what was collected; the store then counts and prices it
      content = Row(children: [
        Expanded(
          child: OutlinedButton.icon(
            onPressed: () => _sheet(context, PickedUpSheet(order: order, editing: true)),
            icon: const Icon(Icons.edit_outlined),
            label: const Text('Edit items'),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: FilledButton(
            onPressed: () => _simple(context, ref,
                title: 'Handed to store?',
                body: 'Confirm the clothes are with ${order.store?.name ?? 'the store'}. After this the store counts and prices them, and you can no longer edit the items.',
                status: 'in_process',
                done: 'Marked as handed to the store'),
            child: const Text('Handed to store'),
          ),
        ),
      ]);
    } else if (order.status == 'in_process') {
      content = Text('At the store. It moves to your Deliveries once the store marks it ready.',
          textAlign: TextAlign.center, style: text.bodyMedium?.copyWith(color: AppColors.textMuted));
    } else if (order.readyToDeliver) {
      content = PrimaryButton(
        label: 'Start delivery',
        onPressed: () => _simple(context, ref,
            title: 'Start delivery?', body: 'The customer\'s order will show as out for delivery.', status: 'out_for_delivery', done: 'Out for delivery'),
      );
    } else if (order.outForDelivery) {
      content = two(
        "Couldn't deliver",
        () => _sheet(context, FailedSheet(order: order, reasons: deliveryFailureReasons, title: "Couldn't deliver")),
        'Delivered',
        () => _sheet(context, DeliveredSheet(order: order)),
      );
    } else {
      return const SizedBox.shrink();
    }

    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x14000000), blurRadius: 12, offset: Offset(0, -2))]),
      child: SafeArea(top: false, child: content),
    );
  }
}

/// Optional proof photo: camera on a phone (the file picker on web).
class PhotoPicker extends StatelessWidget {
  const PhotoPicker({super.key, required this.photo, required this.onChanged, this.label = 'Add photo (optional)'});

  final ProofPhoto? photo;
  final ValueChanged<ProofPhoto?> onChanged;
  final String label;

  Future<void> _take(BuildContext context) async {
    try {
      final file = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1280, imageQuality: 70);
      if (file == null) return;
      final bytes = await file.readAsBytes();
      final mime = file.mimeType ?? (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
      onChanged(ProofPhoto(bytes, mimeType: mime));
    } catch (_) {
      if (context.mounted) _toast(context, "Couldn't open the camera");
    }
  }

  @override
  Widget build(BuildContext context) {
    if (photo == null) {
      return OutlinedButton.icon(onPressed: () => _take(context), icon: const Icon(Icons.photo_camera_outlined), label: Text(label));
    }
    return Row(children: [
      ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(photo!.bytes, width: 64, height: 64, fit: BoxFit.cover)),
      const SizedBox(width: 12),
      const Expanded(child: Text('Photo added')),
      TextButton(onPressed: () => onChanged(null), child: const Text('Remove')),
    ]);
  }
}

class _SheetFrame extends StatelessWidget {
  const _SheetFrame({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: AppColors.border, borderRadius: BorderRadius.circular(2)))),
          const SizedBox(height: 12),
          Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          ...children,
        ]),
      ),
    );
  }
}

/// Opens the order's invoice (a short-lived link) in the phone's browser, to show, print or share.
Future<void> openInvoice(BuildContext context, WidgetRef ref, String orderId) async {
  try {
    final url = await ref.read(orderActionsProvider).invoiceUrl(orderId);
    final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) _toast(context, "Couldn't open the invoice on this phone");
  } on ApiException catch (e) {
    if (context.mounted) _toast(context, e.message);
  }
}

/// Picked up: the garments collected, each with its service and any remark (the store prices them), or just a
/// count for bags. Optional note and photo. With [editing], corrects a pickup already recorded (until the
/// clothes are handed to the store): it starts from the recorded counts and saves them again.
class PickedUpSheet extends ConsumerStatefulWidget {
  const PickedUpSheet({super.key, required this.order, this.editing = false});

  final DriverOrder order;
  final bool editing;

  @override
  ConsumerState<PickedUpSheet> createState() => _PickedUpSheetState();
}

class _PickedUpSheetState extends ConsumerState<PickedUpSheet> {
  late final List<PickupLine> _lines = [
    for (final i in widget.order.items)
      // Skip a garment added at pickup and then set to 0: nothing of it was ordered or collected
      if (i.quantity > 0 || (i.pickupQuantity ?? 0) > 0)
        PickupLine(itemId: i.itemId, name: i.name, serviceId: i.serviceId, quantity: i.pickupQuantity ?? i.quantity, remarks: i.note ?? ''),
  ];
  // Count-only mode (no garment lines): an edit starts from the count recorded at pickup
  late int _count = widget.editing && widget.order.pickupCount > 0 ? widget.order.pickupCount : widget.order.itemCount;
  final _note = TextEditingController();
  ProofPhoto? _photo;
  bool _saving = false;

  int get _pieces => _lines.isEmpty ? _count : _lines.fold(0, (sum, l) => sum + l.quantity);

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _addGarment(PartnerCatalogue catalogue) async {
    final picked = await showModalBottomSheet<({String? itemId, String name})>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (_) => _GarmentPicker(items: catalogue.items),
    );
    if (picked == null) return;
    final serviceId = catalogue.defaultService?.id;
    setState(() {
      final same = _lines.where((l) => l.serviceId == serviceId && (picked.itemId != null ? l.itemId == picked.itemId : l.itemId == null && l.name.toLowerCase() == picked.name.toLowerCase())).firstOrNull;
      if (same != null) {
        same.quantity++;
      } else {
        _lines.add(PickupLine(itemId: picked.itemId, name: picked.name, serviceId: serviceId));
      }
    });
  }

  Future<void> _save() async {
    if (_pieces <= 0) return _toast(context, 'Count at least one piece');
    setState(() => _saving = true);
    try {
      final actions = ref.read(orderActionsProvider);
      if (_lines.isNotEmpty) await actions.savePickupItems(widget.order.id, _lines);
      await actions.setStatus(widget.order.id, 'picked_up', itemCount: _pieces, note: _note.text, photo: _photo);
      if (!mounted) return;
      Navigator.pop(context);
      _toast(context, '${widget.editing ? 'Pickup updated' : 'Picked up'} · $_pieces piece${_pieces == 1 ? '' : 's'}');
    } on ApiException catch (e) {
      if (mounted) _toast(context, e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final catalogue = ref.watch(partnerCatalogueProvider);
    final cat = catalogue.value;
    final expected = widget.order.itemCount;
    final mismatch = widget.order.items.isNotEmpty && _pieces != expected;
    return _SheetFrame(title: widget.editing ? 'Edit pickup' : 'Picked up', children: [
      if (widget.editing)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Text('Correct the garments you collected. You can edit until you hand the clothes to the store.',
              style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
        ),
      if (_lines.isEmpty) ...[
        Row(children: [
          Expanded(child: Text('Pieces collected', style: text.titleSmall)),
          IconButton.outlined(onPressed: _count > 0 ? () => setState(() => _count--) : null, icon: const Icon(Icons.remove)),
          SizedBox(width: 48, child: Text('$_count', textAlign: TextAlign.center, style: text.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
          IconButton.outlined(onPressed: () => setState(() => _count++), icon: const Icon(Icons.add)),
        ]),
        Text('Count bags or pieces, or add the garments one by one below. The store counts again and prices the order.',
            style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
      ] else
        for (final l in _lines) _PickupLineTile(key: ObjectKey(l), line: l, catalogue: cat, onChanged: () => setState(() {}), onRemove: () => setState(() => _lines.remove(l))),
      const SizedBox(height: 8),
      OutlinedButton.icon(
        onPressed: cat == null ? null : () => _addGarment(cat),
        icon: catalogue.isLoading ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.add),
        label: Text(catalogue.hasError ? "Couldn't load garments" : 'Add garment'),
      ),
      const SizedBox(height: 10),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: mismatch ? const Color(0xFFFFF4E5) : const Color(0xFFF3F6F9), borderRadius: BorderRadius.circular(12)),
        child: Text(
          mismatch
              ? 'Total $_pieces · the order says $expected. Add a note about the difference.'
              : 'Total $_pieces piece${_pieces == 1 ? '' : 's'}${widget.order.items.isNotEmpty ? ' · matches the order' : ''}',
          style: text.titleSmall?.copyWith(color: mismatch ? const Color(0xFF92400E) : AppColors.textMuted, fontWeight: FontWeight.w600),
        ),
      ),
      const SizedBox(height: 12),
      TextField(
        controller: _note,
        maxLength: 500,
        maxLines: 2,
        decoration: InputDecoration(hintText: widget.editing ? 'What changed (e.g. one more shirt found)' : 'Note (e.g. stain on one shirt)', isDense: true),
      ),
      PhotoPicker(photo: _photo, onChanged: (p) => setState(() => _photo = p), label: widget.editing ? 'New photo (optional)' : 'Photo of the clothes (optional)'),
      const SizedBox(height: 16),
      PrimaryButton(label: widget.editing ? 'Save changes' : 'Confirm pickup', loading: _saving, onPressed: _save),
    ]);
  }
}

/// One garment line: name, service, − count +, remark.
class _PickupLineTile extends StatelessWidget {
  const _PickupLineTile({super.key, required this.line, required this.catalogue, required this.onChanged, required this.onRemove});

  final PickupLine line;
  final PartnerCatalogue? catalogue;
  final VoidCallback onChanged;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final services = catalogue?.services ?? const <PartnerService>[];
    final value = services.any((s) => s.id == line.serviceId) ? line.serviceId : catalogue?.defaultService?.id;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.fromLTRB(12, 6, 6, 8),
      decoration: BoxDecoration(border: Border.all(color: AppColors.border), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(line.name, style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              if (services.isNotEmpty)
                DropdownButton<String>(
                  value: value,
                  isDense: true,
                  underline: const SizedBox.shrink(),
                  style: text.bodySmall?.copyWith(color: AppColors.secondary, fontWeight: FontWeight.w600),
                  items: [for (final s in services) DropdownMenuItem(value: s.id, child: Text(s.name))],
                  onChanged: (v) {
                    line.serviceId = v;
                    onChanged();
                  },
                ),
            ]),
          ),
          IconButton(
            tooltip: line.quantity <= 1 ? 'Remove' : 'One less',
            onPressed: () {
              if (line.quantity <= 1) return onRemove();
              line.quantity--;
              onChanged();
            },
            icon: Icon(line.quantity <= 1 ? Icons.delete_outline : Icons.remove_circle_outline),
          ),
          SizedBox(width: 28, child: Text('${line.quantity}', textAlign: TextAlign.center, style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
          IconButton(
            tooltip: 'One more',
            onPressed: line.quantity >= 500
                ? null
                : () {
                    line.quantity++;
                    onChanged();
                  },
            icon: const Icon(Icons.add_circle_outline),
          ),
        ]),
        TextFormField(
          initialValue: line.remarks,
          maxLength: 255,
          onChanged: (v) => line.remarks = v,
          decoration: const InputDecoration(hintText: 'Remark (stain, missing button…)', isDense: true, counterText: ''),
        ),
      ]),
    );
  }
}

/// Search the catalogue for a garment, or name one that isn't listed.
class _GarmentPicker extends StatefulWidget {
  const _GarmentPicker({required this.items});

  final List<CatalogueItem> items;

  @override
  State<_GarmentPicker> createState() => _GarmentPickerState();
}

class _GarmentPickerState extends State<_GarmentPicker> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final q = _query.trim().toLowerCase();
    final list = q.isEmpty ? widget.items : widget.items.where((i) => i.name.toLowerCase().contains(q) || (i.category ?? '').toLowerCase().contains(q)).toList();
    final exact = widget.items.any((i) => i.name.toLowerCase() == q);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SizedBox(
          height: MediaQuery.of(context).size.height * 0.7,
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: TextField(
                autofocus: true,
                onChanged: (v) => setState(() => _query = v),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search garments', isDense: true),
              ),
            ),
            Expanded(
              child: ListView(children: [
                if (q.isNotEmpty && !exact)
                  ListTile(
                    leading: const Icon(Icons.add),
                    title: Text('Add "${_query.trim()}"'),
                    subtitle: const Text('Not in the list'),
                    onTap: () => Navigator.pop(context, (itemId: null, name: _query.trim())),
                  ),
                for (final i in list)
                  ListTile(
                    title: Text(i.name),
                    subtitle: i.category == null ? null : Text(i.category!),
                    onTap: () => Navigator.pop(context, (itemId: i.id, name: i.name)),
                  ),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Delivered: shows the bill, collects any balance in cash or by UPI, optional proof photo.
class DeliveredSheet extends ConsumerStatefulWidget {
  const DeliveredSheet({super.key, required this.order});

  final DriverOrder order;

  @override
  ConsumerState<DeliveredSheet> createState() => _DeliveredSheetState();
}

class _DeliveredSheetState extends ConsumerState<DeliveredSheet> {
  late final _cash = TextEditingController(text: widget.order.amountToCollect > 0 ? _plain(widget.order.amountToCollect) : '');
  final _upiRef = TextEditingController();
  late final _receiver = TextEditingController(text: widget.order.customerName ?? '');
  final _note = TextEditingController();
  // One id per collection, so a retry after a dropped connection isn't recorded twice
  late final String _requestId = '${widget.order.id.substring(0, 8)}-${DateTime.now().millisecondsSinceEpoch}';
  String _method = 'cash';
  bool _upiRecorded = false;
  ProofPhoto? _photo;
  bool _saving = false;
  String? _error;

  static String _plain(double v) => v == v.roundToDouble() ? v.toInt().toString() : v.toStringAsFixed(2);

  @override
  void initState() {
    super.initState();
    _cash.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _cash.dispose();
    _upiRef.dispose();
    _receiver.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final due = widget.order.amountToCollect;
    double? cash;
    if (due > 0 && _method == 'cash') {
      cash = double.tryParse(_cash.text.trim());
      if (cash == null || cash < due) return setState(() => _error = 'Collect at least ${rupees(due)}');
    }
    if (due > 0 && _method == 'upi' && !_upiRecorded && _upiRef.text.trim().length < 4) {
      return setState(() => _error = 'Enter the UPI transaction reference');
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final actions = ref.read(orderActionsProvider);
    try {
      if (due > 0 && _method == 'upi' && !_upiRecorded) {
        await actions.collectPayment(widget.order.id, amount: due, method: 'upi', reference: _upiRef.text, requestId: _requestId);
        _upiRecorded = true;
      }
      await actions.setStatus(widget.order.id, 'delivered', cashCollected: cash, note: _note.text, photo: _photo, receiverName: _receiver.text);
      if (!mounted) return;
      Navigator.pop(context);
      _toast(context, due <= 0 ? 'Delivered' : 'Delivered · ${rupees(due)} by ${_method == 'upi' ? 'UPI' : 'cash'}');
    } on ApiException catch (e) {
      if (mounted) _toast(context, _upiRecorded ? 'UPI payment saved. ${e.message}' : e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final due = widget.order.amountToCollect;
    final summary = ref.watch(orderSummaryProvider(widget.order.id)).value;
    final cash = double.tryParse(_cash.text.trim()) ?? 0;
    return _SheetFrame(title: 'Delivered', children: [
      if (summary != null)
        Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: const Color(0xFFF3F6F9), borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: Text(summary.hasInvoice ? 'Invoice ${summary.invoiceNumber}' : 'Invoice not issued yet', style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
              Text('${summary.totalGarments} garment${summary.totalGarments == 1 ? '' : 's'}', style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
            ]),
            const SizedBox(height: 4),
            Text('Total ${rupees(summary.total)} · Paid ${rupees(summary.amountPaid)} · ${summary.balanceDue > 0 ? 'Balance ${rupees(summary.balanceDue)}' : summary.paymentStateLabel}',
                style: text.bodyMedium),
            if (summary.hasInvoice)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: () => openInvoice(context, ref, widget.order.id),
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: const Text('View / share invoice'),
                ),
              ),
          ]),
        ),
      if (due > 0) ...[
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: const Color(0xFFFFF4E5), borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            const Icon(Icons.payments_outlined, color: Color(0xFFB45309)),
            const SizedBox(width: 10),
            Expanded(child: Text('Collect ${rupees(due)}', style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700, color: const Color(0xFF92400E)))),
          ]),
        ),
        const SizedBox(height: 12),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'cash', label: Text('Cash'), icon: Icon(Icons.payments_outlined)),
            ButtonSegment(value: 'upi', label: Text('UPI'), icon: Icon(Icons.qr_code_2)),
          ],
          selected: {_method},
          onSelectionChanged: _upiRecorded ? null : (v) => setState(() {
            _method = v.first;
            _error = null;
          }),
        ),
        const SizedBox(height: 12),
        if (_method == 'cash') ...[
          TextField(
            controller: _cash,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
            decoration: InputDecoration(labelText: 'Cash received (₹)', errorText: _error, isDense: true),
          ),
          if (cash > due)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('Return ${rupees(((cash - due) * 100).round() / 100)} change', style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
            ),
        ] else if (_upiRecorded)
          Text('UPI payment of ${rupees(due)} saved.', style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w600))
        else
          TextField(
            controller: _upiRef,
            maxLength: 60,
            decoration: InputDecoration(labelText: 'UPI transaction reference', hintText: 'From the customer\'s payment screen', errorText: _error, isDense: true),
          ),
        const SizedBox(height: 12),
      ] else
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Text('Nothing to collect (${widget.order.paymentLabel}).', style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
        ),
      TextField(
        controller: _receiver,
        maxLength: 100,
        textCapitalization: TextCapitalization.words,
        decoration: const InputDecoration(labelText: 'Received by', hintText: 'Customer, family member, security…', isDense: true),
      ),
      TextField(controller: _note, maxLength: 500, maxLines: 2, decoration: const InputDecoration(hintText: 'Note (optional, e.g. handed to security)', isDense: true)),
      PhotoPicker(photo: _photo, onChanged: (p) => setState(() => _photo = p), label: 'Proof photo (optional)'),
      const SizedBox(height: 16),
      PrimaryButton(
        label: due <= 0 ? 'Mark delivered' : (_method == 'upi' ? 'UPI received · mark delivered' : 'Cash collected · mark delivered'),
        loading: _saving,
        onPressed: _save,
      ),
    ]);
  }
}

/// A pickup or delivery that couldn't be done (D3): reason, note, optional photo.
class FailedSheet extends ConsumerStatefulWidget {
  const FailedSheet({super.key, required this.order, required this.reasons, required this.title});

  final DriverOrder order;
  final List<String> reasons;
  final String title;

  @override
  ConsumerState<FailedSheet> createState() => _FailedSheetState();
}

class _FailedSheetState extends ConsumerState<FailedSheet> {
  String? _reason;
  final _note = TextEditingController();
  ProofPhoto? _photo;
  bool _saving = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_reason == null) return _toast(context, 'Choose a reason');
    if (_reason == 'Other' && _note.text.trim().isEmpty) return _toast(context, 'Add a short note for "Other"');
    setState(() => _saving = true);
    try {
      await ref.read(orderActionsProvider).reportFailed(widget.order.id, reason: _reason!, note: _note.text, photo: _photo);
      if (!mounted) return;
      Navigator.pop(context);
      _toast(context, widget.order.atPickup ? 'Pickup attempt recorded. The store will follow up.' : 'Delivery attempt recorded. The order is back with the store.');
    } on ApiException catch (e) {
      if (mounted) _toast(context, e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return _SheetFrame(title: widget.title, children: [
      RadioGroup<String>(
        groupValue: _reason,
        onChanged: (v) => setState(() => _reason = v),
        child: Column(children: [
          for (final r in widget.reasons)
            RadioListTile<String>(value: r, title: Text(r), dense: true, contentPadding: EdgeInsets.zero, activeColor: AppColors.secondary),
        ]),
      ),
      TextField(controller: _note, maxLength: 500, maxLines: 2, decoration: const InputDecoration(hintText: 'Note (what happened)', isDense: true)),
      PhotoPicker(photo: _photo, onChanged: (p) => setState(() => _photo = p), label: 'Photo (optional, e.g. locked door)'),
      const SizedBox(height: 16),
      FilledButton(
        style: FilledButton.styleFrom(backgroundColor: AppColors.error),
        onPressed: _saving ? null : _save,
        child: _saving ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Report'),
      ),
    ]);
  }
}
