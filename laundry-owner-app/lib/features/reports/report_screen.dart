import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'report_charts.dart';
import 'report_data.dart';
import 'report_math.dart';
import 'report_table.dart';

const _types = {'': 'All orders', 'online': 'App & pickup', 'offline': 'Counter (POS)'};

/// Any report in the API's shape: period, key figures, charts, tables and notes. Opens on this month (unpaid dues: all dates).
class ReportScreen extends ConsumerStatefulWidget {
  const ReportScreen({super.key, required this.reportKey});
  final String reportKey;

  @override
  ConsumerState<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends ConsumerState<ReportScreen> {
  // null: the report's own default
  String? _from, _to;
  String _group = '';
  String _type = '';

  @override
  Widget build(BuildContext context) {
    final list = ref.watch(reportListProvider);
    final def = asList(list.value?['reports']).where((r) => r['key'] == widget.reportKey).firstOrNull;
    if (def == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Report')),
        body: AsyncBody(
          value: list,
          onRefresh: () => ref.refresh(reportListProvider.future),
          data: (_) => const PageList(children: [EmptyState(icon: Icons.bar_chart_rounded, title: 'This report is not available')]),
        ),
      );
    }

    final open = def['openRange'] == true;
    final presets = reportPresets(openRange: open);
    final start = presets.firstWhere((p) => p.key == (open ? 'all' : 'month'));
    final from = _from ?? start.from, to = _to ?? start.to;
    final q = (key: widget.reportKey, from: from, to: to, group: def['usesGroup'] == true ? _group : '', type: def['usesType'] == true ? _type : '');
    final value = ref.watch(reportProvider(q));
    final report = value.isLoading ? null : value.value; // sharing waits for the figures on screen
    final filters = def['usesGroup'] == true || def['usesType'] == true;
    final filtered = q.group.isNotEmpty || q.type.isNotEmpty;

    return Scaffold(
      appBar: AppBar(
        title: Text(str(def['title'])),
        actions: [
          if (filters)
            IconButton(
              tooltip: 'Filters',
              onPressed: () => _filters(def, str(asMap(report?['filters'])['group'])),
              icon: Badge(isLabelVisible: filtered, smallSize: 9, backgroundColor: AppColors.accent, child: const Icon(Icons.tune_rounded)),
            ),
          Builder(
            builder: (c) => IconButton(tooltip: 'Share as CSV', onPressed: report == null ? null : () => _export(c, report), icon: const Icon(Icons.ios_share_rounded)),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(children: [
        Container(
          color: AppColors.surface,
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: _periods(presets, from, to),
        ),
        const Divider(),
        Expanded(
          child: AsyncBody(value: value, onRefresh: () => ref.refresh(reportProvider(q).future), data: (r) => _body(r, from, to, q.type)),
        ),
      ]),
    );
  }

  Widget _periods(List<ReportPreset> presets, String from, String to) {
    final on = presets.where((p) => p.from == from && p.to == to).firstOrNull;
    return _PeriodChips(
      value: on?.key ?? 'custom',
      options: {for (final p in presets) p.key: p.label, 'custom': on == null ? rangeText(from, to) : 'Custom…'},
      onChanged: (k) {
        if (k == 'custom') {
          _custom(from, to);
        } else {
          final p = presets.firstWhere((p) => p.key == k);
          _range(p.from, p.to);
        }
      },
    );
  }

  // A new range lets the server pick days or months again
  void _range(String from, String to) => setState(() {
        _from = from;
        _to = to;
        _group = '';
      });

  Future<void> _custom(String from, String to) async {
    final today = istToday();
    var a = from, b = to;
    final ok = await showAppSheet<bool>(
      context,
      title: 'Custom dates',
      subtitle: 'Up to 3 years',
      builder: (c, set) => [
        DateField(label: 'From', value: a, max: today, onChanged: (v) => set(() => a = v)),
        DateField(label: 'To', value: b, max: today, onChanged: (v) => set(() => b = v)),
        if ((a.isNotEmpty || b.isNotEmpty) && rangeProblem(a, b) != null) Banner2(rangeProblem(a, b)!),
      ],
      footer: (c, _) => FilledButton(onPressed: rangeProblem(a, b) == null ? () => Navigator.pop(c, true) : null, child: const Text('Show report')),
    );
    if (ok == true && mounted) _range(a, b);
  }

  Future<void> _filters(Map<String, dynamic> def, String shownGroup) async {
    var type = _type;
    var group = _group.isEmpty ? (shownGroup.isEmpty ? 'day' : shownGroup) : _group;
    final was = group;
    final ok = await showAppSheet<bool>(
      context,
      title: 'Filters',
      builder: (c, set) => [
        if (def['usesType'] == true)
          Labeled(
            'Orders',
            RadioGroup<String>(
              groupValue: type,
              onChanged: (v) => set(() => type = v ?? ''),
              child: Column(children: [
                for (final e in _types.entries) RadioListTile(value: e.key, title: Text(e.value, style: c.text.bodyMedium), contentPadding: EdgeInsets.zero, dense: true),
              ]),
            ),
          ),
        if (def['usesGroup'] == true)
          Labeled('Show figures', Segmented(value: group, options: const {'day': 'By day', 'month': 'By month'}, onChanged: (v) => set(() => group = v))),
      ],
      footer: (c, _) => FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Apply')),
    );
    if (ok != true || !mounted) return;
    setState(() {
      _type = type;
      if (group != was) _group = group;
    });
  }

  Widget _body(Map<String, dynamic> r, String from, String to, String type) {
    final t = context.text;
    final kpis = asList(r['kpis']), charts = asList(r['charts']), tables = asList(r['tables']);
    final notes = [for (final n in (r['notes'] is List ? r['notes'] as List : const [])) if (str(n).isNotEmpty) str(n)];
    final store = str(asMap(r['filters'])['storeName']);
    final meta = [
      store.isEmpty ? ref.watch(storeNameProvider) : store,
      rangeText(from, to),
      if (type.isNotEmpty) '${_types[type]} only',
      'as of ${formatDateTime(r['generatedAt'])}',
    ].join(' · ');

    return PageList(children: [
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(str(r['description']), style: t.bodyMedium?.copyWith(color: AppColors.slate)),
        const SizedBox(height: 4),
        Text(meta, style: t.bodySmall?.copyWith(color: AppColors.muted)),
      ]),
      if (kpis.isEmpty && charts.isEmpty && tables.isEmpty)
        const EmptyState(icon: Icons.bar_chart_rounded, title: 'No figures yet', message: 'Try other dates, or come back once there are orders.'),
      if (kpis.isNotEmpty) TileGrid(minWidth: 145, gap: 10, children: [for (final k in kpis) _Kpi(k)]),
      for (final c in charts) ReportChart(c, key: ValueKey('chart-${c['key']}')),
      for (final x in tables) ReportTable(key: ValueKey('table-${x['key']}'), table: x, onCsv: (c) => _share(c, r, x)),
      if (notes.isNotEmpty)
        SectionCard(title: 'Notes', icon: Icons.info_outline_rounded, children: [
          for (final n in notes) Padding(padding: const EdgeInsets.only(bottom: 6), child: Text('• $n', style: t.bodySmall?.copyWith(color: AppColors.slate, height: 1.4))),
        ]),
    ]);
  }

  /// One table is shared at once; with more, ask which
  Future<void> _export(BuildContext button, Map<String, dynamic> report) async {
    final tables = asList(report['tables']);
    if (tables.isEmpty) return toast(context, 'This report has no table to share');
    if (tables.length == 1) return _share(button, report, tables.first);
    final pick = await showAppSheet<Map<String, dynamic>>(
      context,
      title: 'Share as CSV',
      subtitle: 'Opens in Excel or Google Sheets',
      builder: (c, _) => [
        Column(children: [
          for (final x in tables)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const IconTile(Icons.table_chart_outlined, tone: Tone.green, size: 40),
              title: Text(str(x['title']), style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              subtitle: Text(plural(asList(x['rows']).length, 'row')),
              onTap: () => Navigator.pop(c, x),
            ),
        ]),
      ],
    );
    if (pick != null && button.mounted) await _share(button, report, pick);
  }

  Future<void> _share(BuildContext button, Map<String, dynamic> report, Map<String, dynamic> table) async {
    final name = csvFilename(report, table);
    final box = button.findRenderObject() as RenderBox?;
    try {
      await SharePlus.instance.share(ShareParams(
        files: [XFile.fromData(utf8.encode(toCsv(table)), mimeType: 'text/csv', name: name)],
        fileNameOverrides: [name],
        subject: '${str(report['title'])}: ${str(table['title'])}',
        sharePositionOrigin: box == null ? null : box.localToGlobal(Offset.zero) & box.size, // iPad needs it
      ));
    } catch (_) {
      if (mounted) toast(context, "Couldn't share the file", error: true);
    }
  }
}

/// Like ChipRow, but brings the chosen period into view (the default one is past the edge of a phone)
class _PeriodChips extends StatefulWidget {
  const _PeriodChips({required this.value, required this.options, required this.onChanged});
  final String value;
  final Map<String, String> options;
  final ValueChanged<String> onChanged;

  @override
  State<_PeriodChips> createState() => _PeriodChipsState();
}

class _PeriodChipsState extends State<_PeriodChips> {
  final _on = GlobalKey();

  void _show({bool animate = true}) => WidgetsBinding.instance.addPostFrameCallback((_) {
        final c = _on.currentContext;
        if (c != null) Scrollable.ensureVisible(c, alignment: 0.5, duration: Duration(milliseconds: animate ? 220 : 0));
      });

  @override
  void initState() {
    super.initState();
    _show(animate: false);
  }

  @override
  void didUpdateWidget(_PeriodChips old) {
    super.didUpdateWidget(old);
    if (old.value != widget.value) _show();
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(children: [
          for (final e in widget.options.entries)
            Padding(
              key: e.key == widget.value ? _on : null,
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                label: Text(e.value),
                selected: e.key == widget.value,
                onSelected: (_) => widget.onChanged(e.key),
                side: BorderSide(color: e.key == widget.value ? AppColors.blue : AppColors.border),
                labelStyle: context.text.labelLarge?.copyWith(color: e.key == widget.value ? AppColors.blue : AppColors.slate, fontWeight: FontWeight.w700),
              ),
            ),
        ]),
      );
}

class _Kpi extends StatelessWidget {
  const _Kpi(this.kpi);
  final Map<String, dynamic> kpi;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    final color = switch (kpi['tone']) { 'good' => AppColors.green, 'bad' => AppColors.red, 'warn' => AppColors.amber, _ => AppColors.navy };
    final words = kpi['format'] == 'text';
    final value = Text(formatValue(kpi['value'], kpi['format']),
        style: (words ? t.titleSmall : t.titleLarge)?.copyWith(fontWeight: FontWeight.w800, color: color, fontSize: words ? 15 : 20));
    return AppCard(
      padding: const EdgeInsets.all(12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(str(kpi['label']), style: t.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        words ? value : FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: value),
        if (str(kpi['hint']).isNotEmpty)
          Padding(padding: const EdgeInsets.only(top: 3), child: Text(str(kpi['hint']), style: t.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11, height: 1.3))),
      ]),
    );
  }
}
