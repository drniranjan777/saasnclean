import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';
import 'report_math.dart';

/// Checked for colour-blind readers and contrast on white. A series keeps its colour: online is always the blue.
const _colors = [Color(0xFF0067B1), Color(0xFF00A38F), Color(0xFFC77700), Color(0xFF8E5BD6)];
const _fixed = {'online': 0, 'offline': 1};
const _axisText = TextStyle(fontSize: 11, color: AppColors.muted, fontWeight: FontWeight.w500);

Color _colorOf(ReportChartData c, int i) => _colors[(_fixed[c.series[i].key] ?? i) % _colors.length];

/// One chart of a report in a card: columns for days and months, ranked bars for names and shares.
class ReportChart extends StatelessWidget {
  const ReportChart(this.json, {super.key});
  final Map<String, dynamic> json;

  @override
  Widget build(BuildContext context) {
    final c = ReportChartData(json);
    return SectionCard(
      title: c.title,
      children: [
        if (!c.hasData)
          Container(
            height: 96,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(12)),
            child: Text('No data for this period', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
          )
        else ...[
          if (c.series.length > 1) _Legend(c),
          Semantics(label: c.summary, container: true, child: ExcludeSemantics(child: c.isPeriod ? _Columns(c) : _RankedBars(c))),
        ],
      ],
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend(this.chart);
  final ReportChartData chart;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Wrap(spacing: 14, runSpacing: 6, children: [
          for (var i = 0; i < chart.series.length; i++)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 10, height: 10, decoration: BoxDecoration(color: _colorOf(chart, i), borderRadius: BorderRadius.circular(3))),
              const SizedBox(width: 6),
              Flexible(child: Text(chart.series[i].label, style: context.text.bodySmall?.copyWith(color: AppColors.slate, fontWeight: FontWeight.w600))),
            ]),
        ]),
      );
}

/// Days or months as (stacked) columns. The value axis stays put; long ranges scroll sideways, newest first in view.
class _Columns extends StatelessWidget {
  const _Columns(this.chart);
  final ReportChartData chart;

  static const _height = 210.0;
  static const _bottom = 26.0; // room for the day labels
  static const _top = 8.0;
  static const _minSlot = 9.0;

  static double _textWidth(BuildContext context, String text) {
    final p = TextPainter(
      text: TextSpan(text: text, style: DefaultTextStyle.of(context).style.merge(_axisText)),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
      maxLines: 1,
    )..layout();
    final width = p.width.ceilToDouble();
    p.dispose();
    return width;
  }

  @override
  Widget build(BuildContext context) {
    final rows = chart.rows.length;
    final max = [for (var i = 0; i < rows; i++) chart.rowTotal(i)].reduce(math.max);
    final step = niceStep(max, whole: chart.format == 'count');
    final top = math.max(1, (max / step - 0.001).ceil()) * step;
    final ticks = (top / step).round();
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.4);
    const plot = _height - _bottom - _top;

    return LayoutBuilder(builder: (context, box) {
      // As wide as its widest label, so a figure is never cut short (₹6,000 read as ₹6,00)
      final axis = [for (var i = 0; i <= ticks; i++) _textWidth(context, shortValue(step * i, chart.format))].reduce(math.max) + 9;
      final view = box.maxWidth - axis;
      final width = math.max(view, rows * _minSlot);
      final slot = width / rows;
      final every = math.max(1, (58 * scale / slot).ceil());
      final bar = math.min(22.0, math.max(3.0, slot * 0.68));
      return SizedBox(
        height: _height,
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SizedBox(
            width: axis,
            child: Stack(children: [
              for (var i = 0; i <= ticks; i++)
                Positioned(
                  right: 7,
                  left: 0,
                  top: _top + plot * (1 - i / ticks) - 8 * scale,
                  child: Text(shortValue(step * i, chart.format), textAlign: TextAlign.right, maxLines: 1, softWrap: false, style: _axisText),
                ),
            ]),
          ),
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              reverse: true,
              child: Container(
                width: width,
                padding: const EdgeInsets.only(top: _top),
                child: BarChart(
                  duration: Duration.zero,
                  BarChartData(
                    minY: 0,
                    maxY: top,
                    alignment: BarChartAlignment.spaceAround,
                    borderData: FlBorderData(show: false),
                    gridData: FlGridData(
                      drawVerticalLine: false,
                      horizontalInterval: step,
                      getDrawingHorizontalLine: (_) => const FlLine(color: AppColors.border, strokeWidth: 1),
                    ),
                    extraLinesData: ExtraLinesData(horizontalLines: [HorizontalLine(y: 0, color: AppColors.border, strokeWidth: 1)]),
                    titlesData: FlTitlesData(
                      leftTitles: const AxisTitles(),
                      rightTitles: const AxisTitles(),
                      topTitles: const AxisTitles(),
                      bottomTitles: AxisTitles(
                        sideTitles: SideTitles(
                          showTitles: true,
                          reservedSize: _bottom,
                          getTitlesWidget: (v, meta) {
                            final i = v.toInt();
                            // Counted from the newest, so the last day is always named
                            if (i < 0 || i >= rows || (rows - 1 - i) % every != 0) return const SizedBox.shrink();
                            return SideTitleWidget(
                              meta: meta,
                              fitInside: SideTitleFitInsideData.fromTitleMeta(meta, distanceFromEdge: 0),
                              child: Text(str(chart.rows[i]['label']), style: _axisText),
                            );
                          },
                        ),
                      ),
                    ),
                    barTouchData: BarTouchData(
                      touchExtraThreshold: EdgeInsets.symmetric(horizontal: slot / 2, vertical: _height),
                      touchTooltipData: BarTouchTooltipData(
                        getTooltipColor: (_) => AppColors.navy,
                        tooltipBorderRadius: BorderRadius.circular(10),
                        tooltipPadding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                        tooltipMargin: 6,
                        maxContentWidth: 210,
                        fitInsideHorizontally: true,
                        fitInsideVertically: true,
                        getTooltipItem: (_, i, _, _) => _tip(context, i),
                      ),
                    ),
                    barGroups: [
                      for (var i = 0; i < rows; i++) BarChartGroupData(x: i, barRods: [_rod(i, bar, top)]),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ]),
      );
    });
  }

  BarChartRodData _rod(int row, double width, double top) {
    const radius = BorderRadius.vertical(top: Radius.circular(4));
    if (chart.series.length == 1) return BarChartRodData(toY: chart.rowTotal(row), width: width, color: _colorOf(chart, 0), borderRadius: radius);
    var at = 0.0;
    final gap = top * 1.5 / (_height - _bottom - _top); // a sliver of white between the parts
    final items = <BarChartRodStackItem>[];
    for (var s = 0; s < chart.series.length; s++) {
      final v = chart.value(row, chart.series[s]);
      if (v <= 0) continue;
      final from = at == 0 || v <= gap ? at : at + gap;
      items.add(BarChartRodStackItem(from, at + v, _colorOf(chart, s)));
      at += v;
    }
    return BarChartRodData(toY: at, width: width, color: Colors.transparent, borderRadius: radius, rodStackItems: items);
  }

  BarTooltipItem _tip(BuildContext context, int row) {
    final small = context.text.bodySmall?.copyWith(color: Colors.white, height: 1.5) ?? const TextStyle(color: Colors.white);
    final bold = small.copyWith(fontWeight: FontWeight.w800);
    final many = chart.series.length > 1;
    return BarTooltipItem(
      str(chart.rows[row]['label']),
      small.copyWith(color: const Color(0xFFC9D6F2), fontWeight: FontWeight.w600),
      textAlign: TextAlign.left,
      children: [
        if (many)
          for (final s in chart.series) ...[
            TextSpan(text: '\n${s.label}  ', style: small),
            TextSpan(text: formatValue(chart.value(row, s), chart.format), style: bold),
          ],
        TextSpan(text: many ? '\nTotal  ' : '\n', style: small),
        TextSpan(text: formatValue(chart.rowTotal(row), chart.format), style: bold),
      ],
    );
  }
}

/// Names (stores, staff, garments, payment modes) one under the other, each with its figure and bar. A share chart also
/// says how much of the whole each is.
class _RankedBars extends StatefulWidget {
  const _RankedBars(this.chart);
  final ReportChartData chart;

  @override
  State<_RankedBars> createState() => _RankedBarsState();
}

class _RankedBarsState extends State<_RankedBars> {
  static const _first = 8;
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    final c = widget.chart;
    final max = [for (var i = 0; i < c.rows.length; i++) c.rowTotal(i)].reduce(math.max);
    final shown = _all ? c.rows.length : math.min(_first, c.rows.length);
    final t = context.text;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (var i = 0; i < shown; i++)
        Padding(
          padding: EdgeInsets.only(top: i == 0 ? 0 : 13),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: Text(str(c.rows[i]['label']), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600))),
              const SizedBox(width: 10),
              Text(formatValue(c.rowTotal(i), c.format), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              if (c.isPie && c.total > 0) Text('  ${decimal(c.rowTotal(i) * 100 / c.total)}%', style: t.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
            const SizedBox(height: 6),
            _bar(c, i, max),
          ]),
        ),
      if (c.rows.length > _first)
        TextButton(onPressed: () => setState(() => _all = !_all), child: Text(_all ? 'Show less' : 'Show all ${c.rows.length}')),
    ]);
  }

  Widget _bar(ReportChartData c, int row, double max) => Container(
        height: 9,
        alignment: Alignment.centerLeft,
        decoration: BoxDecoration(color: AppColors.slateTint, borderRadius: BorderRadius.circular(5)),
        child: FractionallySizedBox(
          widthFactor: max <= 0 ? 0 : (c.rowTotal(row) / max).clamp(0.0, 1.0),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(5),
            child: ColoredBox(
              color: Colors.white,
              child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (final (n, s) in [for (var s = 0; s < c.series.length; s++) if (c.value(row, c.series[s]) > 0) s].indexed) ...[
                  if (n > 0) const SizedBox(width: 2),
                  Expanded(flex: math.max(1, (c.value(row, c.series[s]) * 1000 / c.rowTotal(row)).round()), child: ColoredBox(color: _colorOf(c, s))),
                ],
              ]),
            ),
          ),
        ),
      );
}
