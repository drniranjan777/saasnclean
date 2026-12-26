import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/garment_picture.dart';
import '../shared/weight.dart';
import 'garment_logic.dart';

/// What was chosen for one garment
enum GarmentAct { edit, stage, tag, copy, duplicate, history, remove }

/// The things to do with one garment
Future<GarmentAct?> pickGarmentAct(BuildContext context, Map<String, dynamic> g, {required bool canPrice, required bool canEdit}) => showAppSheet<GarmentAct>(
      context,
      title: str(g['name']),
      subtitle: str(g['tagNumber']),
      builder: (c, _) {
        Widget row(GarmentAct a, IconData icon, String label, {String? hint, bool danger = false}) => InkWell(
              onTap: () => Navigator.pop(c, a),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(children: [
                  IconTile(icon, tone: danger ? Tone.red : Tone.blue, size: 40),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(label, style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: danger ? AppColors.red : null)),
                      if (hint != null) Text(hint, style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
                    ]),
                  ),
                ]),
              ),
            );
        return [
          Column(children: [
            if (canEdit) row(GarmentAct.edit, Icons.edit_rounded, canPrice ? 'Price & details' : 'Details', hint: canPrice ? 'Service, price, colour, brand, note' : 'Colour, brand, note'),
            if (g['status'] != 'delivered') row(GarmentAct.stage, Icons.sync_alt_rounded, 'Move to another stage', hint: 'Now: ${stageLabel(g['status'])}'),
            row(GarmentAct.tag, Icons.sell_rounded, toInt(g['tagPrintCount']) > 0 ? 'Print the tag again' : 'Print the tag'),
            if (canPrice) ...[
              row(GarmentAct.copy, Icons.copy_all_rounded, 'Clone', hint: 'A copy with colour, brand and note'),
              row(GarmentAct.duplicate, Icons.control_point_duplicate_rounded, 'Duplicate', hint: 'Same garment, service and price only'),
            ],
            row(GarmentAct.history, Icons.history_rounded, 'History'),
            if (canPrice) row(GarmentAct.remove, Icons.delete_outline_rounded, 'Remove', danger: true),
          ]),
        ];
      },
    );

Future<String?> pickStage(BuildContext context, List<String> stages, {String? now, String title = 'Move to'}) => showAppSheet<String>(
      context,
      title: title,
      builder: (c, _) => [
        Column(children: [
          for (final s in stages)
            InkWell(
              onTap: () => Navigator.pop(c, s),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Row(children: [
                  Container(width: 12, height: 12, decoration: BoxDecoration(color: stageTone(s).color, shape: BoxShape.circle)),
                  const SizedBox(width: 14),
                  Expanded(child: Text(stageLabel(s), style: c.text.bodyLarge?.copyWith(fontWeight: FontWeight.w700, fontSize: 15))),
                  if (s == now) const Icon(Icons.check_rounded, color: AppColors.blue),
                ]),
              ),
            ),
        ]),
      ],
    );

/// Edit a garment. [onSave] gets only the fields that changed.
Future<bool> editGarment(BuildContext context, Map<String, dynamic> g,
    {required List<Map<String, dynamic>> services, required bool canPrice, required Future<String?> Function(Map<String, dynamic> body) onSave}) {
  final v = {for (final k in ['color', 'brand', 'size', 'fabric', 'remarks']) k: str(g[k])};
  final money = {for (final k in ['price', 'discount', 'extraCharges']) k: _amount(g[k])};
  // By weight: the price is worked out from the price of 1 kg
  final weighed = toNum(g['kg']) > 0 || perKg(g);
  final kg = TextEditingController(text: toNum(g['kg']) > 0 ? kgNumber(g['kg']) : ''), pieces = TextEditingController(text: typedPieces(g['pieces'])), rate = TextEditingController(text: _amount(g['kgRate'] ?? g['perKgPrice'] ?? (weighed && toNum(g['kg']) > 0 ? toNum(g['price']) / toNum(g['kg']) : null)));
  int price() => weighed ? weightPaise(kg.text, rate.text) : toPaise(money['price']);
  var service = str(g['serviceId']);
  final names = {for (final s in services) str(s['id']): str(s['name'])};
  Widget amount(String key, String label) => AppField(label: label, initial: money[key]!, kind: FieldKind.number, prefix: currencyPrefix, onChanged: (x) => money[key] = x);
  Widget text(String key, String label, {int lines = 1, int max = 60}) => AppField(label: label, initial: v[key]!, maxLines: lines, maxLength: max, onChanged: (x) => v[key] = x);
  return showFormSheet(
    context,
    title: str(g['name']),
    subtitle: str(g['tagNumber']),
    problem: () => !canPrice ? null : (weighed ? weightProblem(kg.text, rate.text, 100000) : null) ?? (toPaise(money['discount']) > price() ? 'The discount is more than the price.' : null),
    fields: (c, set) => [
      if (canPrice) ...[
        if (names.isNotEmpty) AppDropdown<String>(label: 'Service', value: service, options: names, onChanged: (x) => set(() => service = x ?? service)),
        if (weighed) WeightFields(kg: kg, rate: rate, pieces: pieces, onChanged: () => set(() {})),
        FieldRow([if (!weighed) amount('price', 'Price'), amount('discount', 'Discount'), amount('extraCharges', 'Extra')]),
      ],
      FieldRow([text('color', 'Colour'), text('brand', 'Brand')]),
      FieldRow([text('size', 'Size', max: 30), text('fabric', 'Fabric')]),
      text('remarks', 'Note', lines: 2, max: 255),
    ],
    onSave: () => onSave({
      if (canPrice && service != str(g['serviceId'])) 'serviceId': service,
      if (canPrice && weighed && (toNum(kg.text) != toNum(g['kg']) || toPaise(rate.text) != toPaise(g['kgRate']))) ...{'kg': toNum(kg.text), 'kgRate': toNum(rate.text)},
      if (canPrice && weighed && toInt(pieces.text) != toInt(g['pieces'])) 'pieces': toInt(pieces.text) > 0 ? toInt(pieces.text) : null,
      if (canPrice)
        for (final e in money.entries)
          if (!(weighed && e.key == 'price') && toPaise(e.value) != toPaise(g[e.key])) e.key: toNum(e.value),
      for (final e in v.entries)
        if (e.value.trim() != str(g[e.key])) e.key: e.value.trim(),
    }),
  );
}

String _amount(Object? v) {
  final n = toNum(v);
  return n == 0 ? '' : (n == n.roundToDouble() ? '${n.toInt()}' : n.toStringAsFixed(2));
}

final garmentByTagProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, tag) async => (await ref.watch(apiProvider).get('/admin/garments/by-tag/${Uri.encodeComponent(tag)}')).map);

Future<void> showGarmentHistory(BuildContext context, Map<String, dynamic> g) => showSheetWidget<void>(context, _History(g));

class _History extends ConsumerWidget {
  const _History(this.g);
  final Map<String, dynamic> g;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(garmentByTagProvider(str(g['tagNumber'])));
    return SheetFrame(title: str(g['name']), subtitle: str(g['tagNumber']), children: [
      if (v.hasError && !v.hasValue)
        Banner2(ApiException.from(v.error!).message, tone: Tone.red)
      else if (!v.hasValue)
        const SizedBox(height: 140, child: Center(child: CircularProgressIndicator()))
      else
        GarmentEvents(asList(v.value!['events'])),
    ]);
  }
}

class GarmentEvents extends StatelessWidget {
  const GarmentEvents(this.events, {super.key});
  final List<Map<String, dynamic>> events;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (events.isEmpty) Text('Nothing recorded yet.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
        for (final e in events)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.only(left: 12),
            decoration: const BoxDecoration(border: Border(left: BorderSide(color: AppColors.sky, width: 2.5))),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(garmentEventText(e), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(
                [formatDateTime(e['createdAt'] ?? e['created_at']), asMap(e['actor'])['name'], e['note']].map(str).where((s) => s.isNotEmpty).join(' · '),
                style: context.text.bodySmall?.copyWith(color: AppColors.muted),
              ),
            ]),
          ),
      ]);
}

/// A garment row in the list
class GarmentTile extends StatelessWidget {
  const GarmentTile({super.key, required this.g, required this.selected, required this.selecting, required this.showPrice, required this.onTap, required this.onSelect, required this.onStage});
  final Map<String, dynamic> g;
  final bool selected;
  final bool selecting;
  final bool showPrice;
  final VoidCallback onTap;
  final VoidCallback onSelect;
  final VoidCallback? onStage;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    final d = [if (toNum(g['kg']) > 0) showPrice ? weightText(g['kg'], g['kgRate'], g['pieces']) : weightText(g['kg'], null, g['pieces']), garmentDetails(g)].where((s) => s.isNotEmpty).join(' · ');
    return AppCard(
      padding: const EdgeInsets.fromLTRB(4, 10, 12, 10),
      color: selected ? AppColors.blueTint : null,
      borderColor: selected ? AppColors.blue : null,
      onTap: selecting ? onSelect : onTap,
      child: Row(children: [
        Checkbox(value: selected, onChanged: (_) => onSelect(), semanticLabel: 'Select ${g['tagNumber']}'),
        GarmentPicture(name: str(g['name']), size: 42),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(str(g['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            Text('${g['tagNumber']}${toInt(g['tagPrintCount']) > 0 ? ' · printed' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11.5)),
            Text([str(g['serviceName']), d].where((s) => s.isNotEmpty).join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.slate, fontSize: 11.5)),
            const SizedBox(height: 5),
            Pill(stageLabel(g['status']), tone: stageTone(g['status']), onTap: selecting ? null : onStage),
          ]),
        ),
        const SizedBox(width: 8),
        if (showPrice) Text(rupees(g['lineTotal']), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
      ]),
    );
  }
}
