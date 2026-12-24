import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'report_math.dart';

/// Colours of an order status, as on the orders screens
Tone statusTone(Object? status) => switch (status) {
      'pending' => Tone.amber,
      'confirmed' || 'pickup_scheduled' || 'picked_up' => Tone.blue,
      'in_process' => Tone.sky,
      'ready' || 'delivered' || 'collected' => Tone.green,
      'out_for_delivery' => Tone.orange,
      'ready_for_pickup' => Tone.violet,
      'cancelled' => Tone.red,
      _ => Tone.slate,
    };

/// A report table as a two-line list: name and headline figure, a tap shows every column. Days without anything are
/// left out until asked for (the CSV always has them).
class ReportTable extends StatefulWidget {
  const ReportTable({super.key, required this.table, required this.onCsv});
  final Map<String, dynamic> table;
  final void Function(BuildContext context) onCsv;

  @override
  State<ReportTable> createState() => _ReportTableState();
}

class _ReportTableState extends State<ReportTable> {
  static const _page = 8;
  int _limit = _page;
  bool _empty = false;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    final table = widget.table;
    final cols = asList(table['columns']);
    final all = asList(table['rows']);
    final busy = all.where((r) => !isEmptyPeriod(r, cols)).toList();
    final quiet = all.length - busy.length;
    final rows = _empty ? all : busy;
    final shown = rows.take(_limit).toList();
    final more = rows.length - shown.length;
    final totals = all.isNotEmpty && table['totals'] is Map ? asMap(table['totals']) : null;
    final note = str(table['note']);
    final quietText = plural(quiet, 'empty row');

    return SectionCard(
      title: str(table['title']),
      subtitle: [plural(all.length, 'row'), if (note.isNotEmpty) note].join(' · '),
      trailing: Builder(
        builder: (c) => IconButton(tooltip: 'Share ${str(table['title'])} as CSV', onPressed: () => widget.onCsv(c), icon: const Icon(Icons.ios_share_rounded, size: 20, color: AppColors.blue)),
      ),
      children: [
        if (all.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text(str(table['empty']).isEmpty ? 'Nothing to show for this period.' : str(table['empty']),
                textAlign: TextAlign.center, style: t.bodyMedium?.copyWith(color: AppColors.muted)),
          ),
        for (final r in shown) ...[
          const Divider(),
          _Row(row: r, columns: cols, onTap: () => _details(context, str(formatValue(r[cols.first['key']], cols.first['format'])), r, cols)),
        ],
        if (totals != null && busy.isNotEmpty) ...[
          const Divider(),
          const SizedBox(height: 8),
          DecoratedBox(
            decoration: BoxDecoration(color: AppColors.blueTint, borderRadius: BorderRadius.circular(10)),
            child: _Row(row: {...totals, str(cols.first['key']): 'Total'}, columns: cols, total: true, onTap: () => _details(context, 'Total', totals, cols)),
          ),
        ],
        if (more > 0)
          Wrap(alignment: WrapAlignment.center, children: [
            TextButton(onPressed: () => setState(() => _limit += 50), child: Text('Show ${more > 50 ? 50 : more} more')),
            if (more > 50) TextButton(onPressed: () => setState(() => _limit = rows.length), child: Text('Show all ${count(rows.length)}')),
          ]),
        if (quiet > 0) TextButton(onPressed: () => setState(() => _empty = !_empty), child: Text(_empty ? 'Hide $quietText' : 'Show $quietText')),
        if (table['truncated'] == true)
          Banner2('Showing the first ${count(all.length)} of ${count(table['totalRows'])} rows. Pick a shorter date range to see them all.'),
      ],
    );
  }

  void _details(BuildContext context, String title, Map<String, dynamic> row, List<Map<String, dynamic>> cols) => showAppSheet<void>(
        context,
        title: title,
        subtitle: str(widget.table['title']),
        builder: (_, _) => [
          Column(children: [
            for (final c in cols.skip(1))
              if (!(title == 'Total' && isBlank(row[c['key']]))) KeyValue(str(c['label']), formatValue(row[c['key']], c['format'])),
          ]),
        ],
      );
}

class _Row extends StatelessWidget {
  const _Row({required this.row, required this.columns, required this.onTap, this.total = false});
  final Map<String, dynamic> row;
  final List<Map<String, dynamic>> columns;
  final VoidCallback onTap;
  final bool total;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    final first = columns.first;
    final head = headlineColumn(columns);
    final status = columns.skip(1).where((c) => c['format'] == 'status' && !isBlank(row[c['key']])).firstOrNull;
    final rest = columns.skip(1).where((c) => c != head && c != status && !isBlank(row[c['key']])).toList();
    // Words first (who, when, where); figures with their name fill what is left
    final words = [for (final c in rest) if (!isNumeric(c)) formatValue(row[c['key']], c['format'])];
    final figures = [for (final c in rest) if (isNumeric(c) && toNum(row[c['key']]) != 0) '${c['label']} ${formatValue(row[c['key']], c['format'])}'];
    final line = [...words.take(3), if (words.length < 2) ...figures.take(2)].join(' · ');
    final strong = t.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy);

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 48),
        child: Padding(
          padding: EdgeInsets.symmetric(vertical: 9, horizontal: total ? 10 : 0),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(formatValue(row[first['key']], first['format']), maxLines: 2, overflow: TextOverflow.ellipsis, style: total ? strong : t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                if (line.isNotEmpty && !total) Text(line, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted)),
                if (status != null && !total)
                  Padding(padding: const EdgeInsets.only(top: 4), child: Pill(formatValue(row[status['key']], 'status'), tone: statusTone(row[status['key']]))),
              ]),
            ),
            if (head != null) ...[
              const SizedBox(width: 12),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 150),
                child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text(formatValue(row[head['key']], head['format']), textAlign: TextAlign.right, style: strong),
                  Text(str(head['label']), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11)),
                ]),
              ),
            ],
            const SizedBox(width: 2),
            const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
          ]),
        ),
      ),
    );
  }
}
