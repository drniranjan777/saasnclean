import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/store_catalogue.dart';
import '../orders/tell_customer.dart';
import 'receiving_count.dart';

/// Counting page for staff standing at the counter: big − / + per garment, and the running count with the one button
/// always in view. Everything starts at the expected number, so a bag that matches is one tap.
class CountForm extends ConsumerStatefulWidget {
  const CountForm({super.key, required this.data, required this.header, required this.onSaved});
  final Map<String, dynamic> data;
  final Widget header;
  final Future<void> Function() onSaved;

  @override
  ConsumerState<CountForm> createState() => _CountFormState();
}

class _CountFormState extends ConsumerState<CountForm> {
  late final _sheet = CountSheet.of(asList(widget.data['items']));
  late final _items = {for (final i in asList(widget.data['items'])) str(i['id']): i};
  late final _services = {for (final s in asList(widget.data['services'])) str(s['id']): str(s['name'])};
  Map<String, dynamic> get _booking => asMap(widget.data['booking']);
  bool _busy = false;
  bool _touched = false;
  bool _tried = false; // show what is missing only after the first try

  void _change(VoidCallback f) => setState(() {
        f();
        _touched = true;
      });

  Future<void> _addExtra() async {
    final item = await pickCatalogueItem(context, storeId: str(_booking['locationId']), title: 'Extra piece', showPrice: false);
    if (item == null || !mounted) return;
    _change(() => _sheet.extra.add(CountLine(id: str(item['id']), name: str(item['name']), received: 1, extra: true)));
  }

  Future<void> _save() async {
    final problem = _sheet.problem;
    if (problem != null) {
      setState(() => _tried = true);
      return toast(context, problem, error: true);
    }
    if (_sheet.differences > 0) {
      final n = _sheet.differences;
      final ok = await confirm(context,
          title: 'Save with ${plural(n, 'difference')}?', message: 'Expected ${_sheet.expected}, received ${_sheet.received}. The count can\'t be changed after this.', action: 'Save count');
      if (!ok || !mounted) return;
    }
    final tell = TellCustomer(context, ref, _booking);
    setState(() => _busy = true);
    try {
      final res = await ref.read(apiProvider).post('/admin/receiving/${_booking['id']}/verify', _sheet.payload);
      HapticFeedback.mediumImpact();
      if (mounted) toast(context, res.message);
      await widget.onSaved(); // shows the result page in place of this one
      await tell.ifMoved(said: res.message);
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _leave() async {
    if (_busy) return;
    if (await confirm(context, title: 'Leave without saving?', message: 'This count will be lost.', action: 'Leave', danger: true) && mounted) {
      setState(() => _touched = false);
      WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? Navigator.maybePop(context) : null);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: !_touched && !_busy,
        onPopInvokedWithResult: (popped, _) => popped ? null : _leave(),
        child: Scaffold(
          appBar: AppBar(title: Text('Order #${_booking['orderNumber']}')),
          body: PageList(children: [
            widget.header,
            if (_sheet.lines.isEmpty) const Banner2('No clothes are listed on this order. Add each piece you count with “Extra piece”.', tone: Tone.blue),
            for (final l in _sheet.lines) _line(l),
            for (final x in _sheet.extra) _line(x),
            OutlinedButton.icon(onPressed: _addExtra, icon: const Icon(Icons.add_rounded, size: 20), label: const Text('Extra piece')),
            AppField(label: 'Note for this receipt (optional)', initial: _sheet.note, maxLines: 2, maxLength: 500, onChanged: (v) => _change(() => _sheet.note = v)),
          ]),
          bottomNavigationBar: _BottomBar(sheet: _sheet, busy: _busy, onSave: _save),
        ),
      );

  Widget _line(CountLine l) => _LineCard(
        key: ObjectKey(l),
        line: l,
        item: l.extra ? const {} : _items[l.id] ?? const {},
        service: l.extra ? '' : _services[str(_items[l.id]?['serviceId'])] ?? '',
        showMissing: _tried,
        onChanged: _change,
        onRemove: l.extra ? () => _change(() => _sheet.extra.remove(l)) : null,
      );
}

class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.sheet, required this.busy, required this.onSave});
  final CountSheet sheet;
  final bool busy;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    final n = sheet.differences;
    final color = n == 0 ? AppColors.green : AppColors.amber;
    return Container(
      decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x1A062C5A), blurRadius: 18, offset: Offset(0, -4))]),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Row(children: [
            Expanded(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: '${sheet.received}', style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                    TextSpan(text: ' of ${sheet.expected}', style: context.text.titleSmall?.copyWith(color: AppColors.muted)),
                  ])),
                ),
                Text(n == 0 ? 'All match' : plural(n, 'difference'),
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: color, fontWeight: FontWeight.w800)),
              ]),
            ),
            const SizedBox(width: 12),
            Expanded(
              flex: 2,
              child: BusyButton(label: 'Confirm receipt', icon: Icons.check_circle_outline_rounded, busy: busy, onPressed: sheet.received == 0 && sheet.expected == 0 ? null : onSave),
            ),
          ]),
        ),
      ),
    );
  }
}

class _LineCard extends StatefulWidget {
  const _LineCard({super.key, required this.line, required this.item, required this.service, required this.showMissing, required this.onChanged, this.onRemove});
  final CountLine line;
  final Map<String, dynamic> item;
  final String service;
  final bool showMissing;
  final void Function(VoidCallback) onChanged;
  final VoidCallback? onRemove;

  @override
  State<_LineCard> createState() => _LineCardState();
}

class _LineCardState extends State<_LineCard> {
  late final _reason = TextEditingController(text: widget.line.reason);
  late bool _open = widget.line.condition.isNotEmpty || widget.line.note.isNotEmpty;
  CountLine get l => widget.line;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  void _set(int n) {
    HapticFeedback.selectionClick();
    widget.onChanged(() => l.received = n.clamp(l.extra ? 1 : 0, 1000));
  }

  Future<void> _type() async {
    var text = '${l.received}';
    final n = await showAppSheet<int>(
      context,
      title: 'How many ${l.name}?',
      builder: (c, set) => [AppField(label: 'Pieces received', initial: text, kind: FieldKind.integer, maxLength: 4, autofocus: true, onChanged: (v) => set(() => text = v))],
      footer: (c, _) => FilledButton(onPressed: text.isEmpty ? null : () => Navigator.pop(c, int.parse(text)), child: const Text('Set count')),
    );
    if (n != null && mounted) _set(n);
  }

  @override
  Widget build(BuildContext context) {
    final i = widget.item;
    final d = l.difference;
    final about = [
      if (widget.service.isNotEmpty) widget.service,
      if (str(i['color']).isNotEmpty) str(i['color']),
      if (str(i['size']).isNotEmpty) str(i['size']),
      if (str(i['itemNote']).isNotEmpty) str(i['itemNote']),
    ].join(' · ');
    final quick = l.extra
        ? const ['Added at the counter', 'Missed at pickup']
        : d < 0
            ? const ['Not in the bag', 'Customer kept it', 'Miscounted at pickup']
            : const ['Extra in the bag', 'Miscounted at pickup'];
    return AppCard(
      color: l.differs ? const Color(0xFFFFFBF1) : null,
      borderColor: l.differs ? const Color(0xFFEBC777) : null,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(l.name, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              if (about.isNotEmpty) Text(about, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              Text(l.extra ? 'Not on the pickup' : 'Ordered ${toInt(i['quantity'])} · Picked up ${i['pickupQuantity'] ?? '—'}',
                  style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
            ]),
          ),
          if (l.differs) Pill(l.extra ? 'Extra' : d < 0 ? '${-d} missing' : '$d extra', tone: Tone.amber),
          if (widget.onRemove != null) IconButton(tooltip: 'Remove ${l.name}', onPressed: widget.onRemove, icon: const Icon(Icons.delete_outline_rounded, color: AppColors.red)),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          _big(Icons.remove_rounded, 'One less ${l.name}', l.received > (l.extra ? 1 : 0) ? () => _set(l.received - 1) : null),
          Expanded(
            child: Semantics(
              button: true,
              label: '${l.received} received. Tap to type',
              excludeSemantics: true,
              child: InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: _type,
                child: SizedBox(
                  height: 56,
                  child: Center(
                    child: FittedBox(
                      child: Text('${l.received}',
                          style: context.text.headlineMedium?.copyWith(fontWeight: FontWeight.w800, color: l.differs ? AppColors.amber : AppColors.navy)),
                    ),
                  ),
                ),
              ),
            ),
          ),
          _big(Icons.add_rounded, 'One more ${l.name}', l.received < 1000 ? () => _set(l.received + 1) : null),
        ]),
        if (l.differs) ...[
          const SizedBox(height: 12),
          AppField(label: l.extra ? 'Why was it not on the pickup? *' : 'Why ${l.received} instead of ${l.expected}? *', controller: _reason, maxLength: 255, onChanged: (v) => widget.onChanged(() => l.reason = v)),
          if (widget.showMissing && l.needsReason)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Text('Give a short reason', style: context.text.bodySmall?.copyWith(color: AppColors.red, fontWeight: FontWeight.w700)),
            ),
          const SizedBox(height: 6),
          Wrap(spacing: 8, children: [
            for (final r in quick)
              ActionChip(
                label: Text(r),
                onPressed: () => widget.onChanged(() {
                  _reason.text = r;
                  l.reason = r;
                }),
              ),
          ]),
        ],
        if (!_open)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 4), minimumSize: const Size(0, 44)),
              onPressed: () => setState(() => _open = true),
              icon: const Icon(Icons.add_rounded, size: 17),
              label: Text(l.extra ? 'Condition' : 'Condition or note'),
            ),
          )
        else ...[
          const SizedBox(height: 12),
          Text('Condition', style: context.text.labelMedium?.copyWith(color: AppColors.slate, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          ChipRow(value: l.condition, options: conditions, onChanged: (v) => widget.onChanged(() => l.condition = v)),
          if (!l.extra) ...[
            const SizedBox(height: 10),
            AppField(label: 'Note (optional)', initial: l.note, maxLength: 500, onChanged: (v) => widget.onChanged(() => l.note = v)),
          ],
        ],
      ]),
    );
  }

  Widget _big(IconData icon, String tip, VoidCallback? onTap) => IconButton.filledTonal(
        tooltip: tip,
        onPressed: onTap,
        style: IconButton.styleFrom(
          fixedSize: const Size(76, 56),
          backgroundColor: AppColors.blueTint,
          foregroundColor: AppColors.blue,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        icon: Icon(icon, size: 30),
      );
}
