import 'dart:math' as math;

import '../../core/utils/format.dart';

/// Dates, figures and CSV of the reports (no widgets), the same rules as the web dashboard's pages/reports/*.js.

// ---- Dates (India days, both ends included) ----
/// Longest range the API accepts (3 years)
const maxReportDays = 1096;

typedef ReportPreset = ({String key, String label, String from, String to});

int daysIn(String from, String to) => DateTime.parse('${to}T12:00:00Z').difference(DateTime.parse('${from}T12:00:00Z')).inDays + 1;

/// Quick choices. "All dates" only for reports that allow an open range (unpaid dues). The financial year is April to March.
List<ReportPreset> reportPresets({bool openRange = false, String? today}) {
  final t = today ?? istToday();
  final month = '${t.substring(0, 8)}01';
  final lastEnd = addDays(month, -1);
  final year = int.parse(t.substring(0, 4));
  final fy = int.parse(t.substring(5, 7)) >= 4 ? year : year - 1;
  return [
    if (openRange) (key: 'all', label: 'All dates', from: '', to: ''),
    (key: 'today', label: 'Today', from: t, to: t),
    (key: 'yesterday', label: 'Yesterday', from: addDays(t, -1), to: addDays(t, -1)),
    (key: '7d', label: '7 days', from: addDays(t, -6), to: t),
    (key: '30d', label: '30 days', from: addDays(t, -29), to: t),
    (key: 'month', label: 'This month', from: month, to: t),
    (key: 'lastMonth', label: 'Last month', from: '${lastEnd.substring(0, 8)}01', to: lastEnd),
    (key: 'fy', label: 'This financial year', from: '$fy-04-01', to: t),
    (key: 'lastFy', label: 'Last financial year', from: '${fy - 1}-04-01', to: '$fy-03-31'),
  ];
}

/// What stops a custom range, or null
String? rangeProblem(String from, String to, {String? today}) {
  if (from.isEmpty || to.isEmpty) return 'Pick both dates';
  if (from.compareTo(to) > 0) return 'The start date is after the end date';
  if (to.compareTo(today ?? istToday()) > 0) return 'The end date is after today';
  if (daysIn(from, to) > maxReportDays) return 'Pick 3 years or less';
  return null;
}

/// "3 Dec 2026", "1 Dec – 20 Dec 2026", "1 Apr 2025 – 31 Mar 2026" or "All dates"
String rangeText(String from, String to) {
  if (from.isEmpty || to.isEmpty) return 'All dates';
  final a = formatDate(from), b = formatDate(to);
  if (from == to) return a;
  return '${from.substring(0, 4) == to.substring(0, 4) ? a.substring(0, a.length - 5) : a} – $b';
}

// ---- Figures, shown by the `format` the API gives them ----
const dash = '—';
const numericFormats = {'money', 'count', 'percent', 'hours'};
bool isNumeric(Map<String, dynamic> column) => numericFormats.contains(column['format']);
bool isBlank(Object? v) => v == null || v == '' || (v is num && !v.isFinite);

/// 1,234.5 with at most [places] decimals
String decimal(num n, [int places = 1]) {
  final fixed = n.abs().toStringAsFixed(places);
  final dot = fixed.indexOf('.');
  final whole = count(dot < 0 ? fixed : fixed.substring(0, dot));
  final rest = dot < 0 ? '' : fixed.substring(dot).replaceFirst(RegExp(r'\.?0+$'), '');
  return '${n < 0 && (whole != '0' || rest.isNotEmpty) ? '-' : ''}$whole$rest';
}

/// "< 1 h", "5.5 h", or "2 d 4 h" from 48 hours on
String hoursText(num h) {
  if (h < 0) return '${decimal(h)} h';
  if (h < 1) return '< 1 h';
  if (h < 48) return '${decimal(h)} h';
  final total = h.round();
  return total % 24 == 0 ? '${total ~/ 24} d' : '${total ~/ 24} d ${total % 24} h';
}

String formatValue(Object? v, Object? format) {
  if (isBlank(v)) return dash;
  if (numericFormats.contains(format) && num.tryParse('$v') == null) return '$v';
  return switch (format) {
    'money' => rupees(v),
    'count' => decimal(toNum(v), 2),
    'percent' => '${decimal(toNum(v))}%',
    'hours' => hoursText(toNum(v)),
    'date' => formatDate(v),
    'datetime' => formatDateTime(v),
    'status' => humanize(v),
    'phone' => formatPhone(v),
    _ => '$v',
  };
}

/// Chart axis ticks: ₹950, ₹1.2K, ₹3.4L
String shortValue(num v, Object? format) {
  final a = v.abs();
  final s = inIndiaCountry && a >= 1e7 ? '${decimal(v / 1e7)}Cr' : inIndiaCountry && a >= 1e5 ? '${decimal(v / 1e5)}L' : a >= 1e6 ? '${decimal(v / 1e6)}M' : a >= 1e4 ? '${decimal(v / 1e3)}K' : decimal(v);
  return switch (format) { 'money' => v < 0 ? '-$currencySymbol${s.substring(1)}' : '$currencySymbol$s', 'percent' => '$s%', 'hours' => '$s h', _ => s };
}

// ---- Tables on a phone: one headline figure per row, the rest on tap ----
const _headline = ['netSales', 'net', 'due', 'spend', 'itemValue', 'invoiceValue', 'amount', 'orders', 'total', 'deliveries', 'hoursLate', 'customers', 'discount'];

/// The column whose figure stands on the right of a row
Map<String, dynamic>? headlineColumn(List<Map<String, dynamic>> columns) {
  final numeric = columns.skip(1).where(isNumeric).toList();
  for (final k in _headline) {
    for (final c in numeric) {
      if (c['key'] == k) return c;
    }
  }
  return numeric.where((c) => c['format'] == 'money').lastOrNull ?? numeric.firstOrNull;
}

/// A day or month in which nothing happened
bool isEmptyPeriod(Map<String, dynamic> row, List<Map<String, dynamic>> columns) =>
    row['bucket'] != null && columns.where(isNumeric).every((c) => toNum(row[c['key']]) == 0);

// ---- Charts ----
class ChartSeries {
  const ChartSeries(this.key, this.label);
  final String key;
  final String label;
}

class ReportChartData {
  ReportChartData(Map<String, dynamic> json)
      : title = str(json['title']),
        kind = str(json['kind']),
        format = str(json['format']),
        rows = asList(json['data']),
        series = [for (final s in asList(json['series'])) ChartSeries(str(s['key']), str(s['label'] ?? s['key']))] {
    if (series.isEmpty) series.add(ChartSeries('value', title));
    if (isPie) _fold();
  }

  static const maxSlices = 8;

  final String title;
  final String kind; // bar | stacked | line | pie
  final String format;
  final List<Map<String, dynamic>> rows;
  final List<ChartSeries> series;

  bool get isPie => kind == 'pie';

  /// Points are days or months, not names (stores, staff, garments)
  bool get isPeriod => rows.isNotEmpty && rows.every((r) => r['bucket'] != null);
  double value(int row, ChartSeries s) => toNum(rows[row][s.key]);
  double rowTotal(int row) => series.fold(0, (n, s) => n + value(row, s));
  double get total => [for (var i = 0; i < rows.length; i++) rowTotal(i)].fold(0, (a, b) => a + b);
  bool get hasData => rows.any((r) => series.any((s) => toNum(r[s.key]) != 0));

  /// Past 8 slices the 7 biggest stay (in the API's order) and the rest become one "Other"
  void _fold() {
    if (rows.length <= maxSlices) return;
    bool other(Map<String, dynamic> r) => str(r['label']).trim().toLowerCase() == 'other';
    final biggest = [for (var i = 0; i < rows.length; i++) if (!other(rows[i])) i]
      ..sort((a, b) {
        final d = toNum(rows[b]['value']).compareTo(toNum(rows[a]['value']));
        return d != 0 ? d : a - b;
      });
    final keep = biggest.take(maxSlices - 1).toSet();
    final rest = [for (var i = 0; i < rows.length; i++) if (!keep.contains(i)) toNum(rows[i]['value'])].fold<double>(0, (a, b) => a + b);
    final kept = [for (var i = 0; i < rows.length; i++) if (keep.contains(i)) rows[i]];
    rows
      ..clear()
      ..addAll([...kept, {'label': 'Other', 'value': (rest * 100).round() / 100}]);
  }

  /// What the chart shows, for screen readers
  String get summary {
    if (!hasData) return '$title: no data for this period.';
    var top = 0;
    for (var i = 1; i < rows.length; i++) {
      if (rowTotal(i) > rowTotal(top)) top = i;
    }
    final adds = isPie || format == 'money' || format == 'count';
    return '$title. ${rows.length} ${isPeriod ? 'periods' : 'items'}.'
        '${adds ? ' Total ${formatValue(total, format)}.' : ''} Highest: ${str(rows[top]['label'])}, ${formatValue(rowTotal(top), format)}.';
  }
}

/// The gap between axis ticks (1, 2 or 5 × a power of ten) so that about [ticks] cover [max]; whole numbers for counts
double niceStep(double max, {int ticks = 4, bool whole = false}) {
  if (max <= 0) return 1;
  final raw = max / ticks;
  final p = math.pow(10, (math.log(raw) / math.ln10).floor()).toDouble();
  final step = [1, 2, 5, 10].map((m) => m * p).firstWhere((s) => s >= raw * 0.999);
  return whole ? math.max(1, step) : step;
}

// ---- CSV ----
final _formula = RegExp(r'^[=+\-@\t\r]');
final _digits = RegExp(r'^\d+$');

/// Customers type their own names: a leading ' keeps a spreadsheet from running text as a formula
String guardText(String s) => _formula.hasMatch(s) ? "'$s" : s;

/// Digits a spreadsheet would mangle (0012, or 16+ digits) are written as ="0012"
String csvText(String s) => _digits.hasMatch(s) && ((s.length > 1 && s[0] == '0') || s.length >= 16) ? '="$s"' : guardText(s);

String _header(Map<String, dynamic> c) {
  final label = str(c['label'] ?? c['key']);
  if (c['format'] == 'hours' && !RegExp(r'\bhours?\b', caseSensitive: false).hasMatch(label)) return '$label (hours)'.trim();
  if (c['format'] == 'percent' && !label.contains('%')) return '$label (%)'.trim();
  return label;
}

String csvValue(Object? v, Object? format) {
  if (isBlank(v)) return '';
  final n = num.tryParse('$v');
  switch (format) {
    case 'money':
      return n == null ? guardText('$v') : n.toStringAsFixed(2);
    case 'count' || 'percent' || 'hours':
      return n == null ? guardText('$v') : (n == n.roundToDouble() ? n.toStringAsFixed(0) : '$n');
    case 'date' || 'datetime':
      if ('$v'.length == 10) return '$v';
      final d = parseDate(v);
      if (d == null) return guardText('$v');
      return format == 'date' ? istToday(d) : '${istToday(d)} ${istNowTime(d)}';
    case 'status':
      return guardText(humanize(v));
    case 'phone':
      final m = mobileDigits(v);
      return csvText(m.isEmpty ? '$v' : m);
    default:
      return csvText('$v');
  }
}

/// A report table as CSV text: UTF-8 with a BOM (Excel then shows ₹ and Indian names), CRLF, every field quoted
String toCsv(Map<String, dynamic> table) {
  final cols = asList(table['columns']);
  final totals = table['totals'] is Map ? asMap(table['totals']) : null;
  String line(Iterable<String> cells) => cells.map((s) => '"${s.replaceAll('"', '""')}"').join(',');
  return '\uFEFF${[
    line(cols.map((c) => guardText(_header(c)))),
    for (final r in asList(table['rows'])) line(cols.map((c) => csvValue(r[c['key']], c['format']))),
    if (totals != null)
      line([for (var i = 0; i < cols.length; i++) i == 0 && isBlank(totals[cols[i]['key']]) ? 'Total' : csvValue(totals[cols[i]['key']], cols[i]['format'])]),
  ].join('\r\n')}\r\n';
}

String slug(Object? s) {
  final t = str(s)
      .replaceAllMapped(RegExp(r'([a-z0-9])([A-Z])'), (m) => '${m[1]}-${m[2]}')
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
      .replaceAll(RegExp(r'^-+|-+$'), '');
  return t.length > 40 ? t.substring(0, 40).replaceAll(RegExp(r'-+$'), '') : t;
}

/// e.g. laundry-store-sales-by-period-main-store-2026-12-01_2026-12-24.csv
String csvFilename(Map<String, dynamic> report, Map<String, dynamic> table) {
  final f = asMap(report['filters']);
  String or(Object? v, String other) => slug(v).isEmpty ? other : slug(v);
  final store = f['locationId'] == null ? 'all-stores' : or(f['storeName'], 'store');
  final dates = str(f['from']).isEmpty ? 'all-dates' : '${f['from']}_${f['to']}';
  return 'laundry-store-${or(report['key'], 'report')}-${or(table['key'], 'table')}-$store-$dates.csv';
}
