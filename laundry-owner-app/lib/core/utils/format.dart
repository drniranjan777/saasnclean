import '../config/env.dart';

// ---- Reading the API's JSON (numbers may arrive as strings: "120.00") ----
double toNum(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;
int toInt(Object? v) => toNum(v).round();
String str(Object? v) => v == null ? '' : '$v';
Map<String, dynamic> asMap(Object? v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};
List<Map<String, dynamic>> asList(Object? v) => v is List ? [for (final e in v) if (e is Map) Map<String, dynamic>.from(e)] : const [];

// ---- Money (worked out in whole paise, as the server does) ----
int toPaise(Object? v) => (toNum(v) * 100).round();
double fromPaise(int p) => p / 100;

/// The store's country, as the server says it (session/subscription.dart); India until then.
String currencySymbol = '₹'; // may end in a space: 'AED '
String get currencyPrefix => '${currencySymbol.trim()} '; // in front of a field
String storeOffset = '+05:30';
bool get inIndiaCountry => currencySymbol == '₹';

void useCountry(Map<String, dynamic> c) {
  if (str(c['symbol']).isNotEmpty) currencySymbol = str(c['symbol']);
  if (RegExp(r'^[+-]\d{2}:\d{2}$').hasMatch(str(c['utcOffset']))) storeOffset = str(c['utcOffset']);
}

String _group(String digits) {
  if (!inIndiaCountry) return digits.replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},');
  if (digits.length <= 3) return digits;
  final last = digits.substring(digits.length - 3);
  var rest = digits.substring(0, digits.length - 3);
  final parts = <String>[];
  while (rest.length > 2) {
    parts.insert(0, rest.substring(rest.length - 2));
    rest = rest.substring(0, rest.length - 2);
  }
  if (rest.isNotEmpty) parts.insert(0, rest);
  return '${parts.join(',')},$last';
}

/// ₹1,20,580 for whole rupees, ₹141.60 otherwise ([exact]: always two decimals)
/// (in the store's currency)
String rupees(Object? value, {bool exact = false}) => money(value, currencySymbol, exact: exact);

String money(Object? value, String symbol, {bool exact = false}) {
  final p = toPaise(value);
  final a = p.abs();
  final whole = _group('${a ~/ 100}');
  final dec = a % 100;
  return '${p < 0 ? '−' : ''}$symbol$whole${exact || dec != 0 ? '.${dec.toString().padLeft(2, '0')}' : ''}';
}

/// ₹1.2L / ₹45K for tight places
String rupeesShort(Object? value) {
  final n = toNum(value);
  final a = n.abs();
  String f(double x) => x >= 100 || x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(1);
  if (inIndiaCountry && a >= 1e7) return '₹${f(n / 1e7)}Cr';
  if (inIndiaCountry && a >= 1e5) return '₹${f(n / 1e5)}L';
  if (a >= 1e6) return '$currencySymbol${f(n / 1e6)}M';
  if (a >= 1e4) return '$currencySymbol${f(n / 1e3)}K';
  return rupees(n.round());
}

/// 1,234
String count(Object? v) => _group('${toInt(v)}');
String plural(int n, String one, [String? many]) => '$n ${n == 1 ? one : many ?? '${one}s'}';

/// "partially_paid" → "Partially paid"
String humanize(Object? v) {
  final s = str(v).replaceAll('_', ' ').trim();
  return s.isEmpty ? '' : s[0].toUpperCase() + s.substring(1);
}

// ---- Dates. The store works in its country's time whatever the phone is set to; days are "YYYY-MM-DD" text. ----
Duration get _offset {
  final m = Duration(hours: int.parse(storeOffset.substring(1, 3)), minutes: int.parse(storeOffset.substring(4)));
  return storeOffset.startsWith('-') ? -m : m;
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const _weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
String _pad2(int n) => n.toString().padLeft(2, '0');

DateTime? parseDate(Object? v) => v == null || '$v'.isEmpty ? null : DateTime.tryParse('$v');

/// The store's wall-clock of a moment (fields only; don't convert it further)
DateTime inIndia(DateTime d) => d.toUtc().add(_offset);
String dayOf(DateTime d) => '${d.year}-${_pad2(d.month)}-${_pad2(d.day)}';
String istToday([DateTime? now]) => dayOf(inIndia(now ?? DateTime.now()));
String istNowTime([DateTime? now]) {
  final d = inIndia(now ?? DateTime.now());
  return '${_pad2(d.hour)}:${_pad2(d.minute)}';
}

String addDays(String day, int n) => dayOf(DateTime.parse('${day}T12:00:00Z').add(Duration(days: n)));

/// "YYYY-MM-DD" when the value starts with a valid day, else ''
String validDay(Object? v) {
  final s = str(v);
  final m = RegExp(r'^\d{4}-\d{2}-\d{2}').firstMatch(s);
  return m != null && DateTime.tryParse('${m[0]}T00:00:00Z') != null ? m[0]! : '';
}

/// Today / Tomorrow / Yesterday / "Mon 22 Dec" (with the year when it isn't this year)
String dayWord(String day, [String? today]) {
  final t = today ?? istToday();
  if (day == t) return 'Today';
  if (day == addDays(t, 1)) return 'Tomorrow';
  if (day == addDays(t, -1)) return 'Yesterday';
  final d = DateTime.parse('${day}T12:00:00Z');
  return '${_weekdays[d.weekday - 1]} ${d.day} ${_months[d.month - 1]}${day.startsWith(t.substring(0, 4)) ? '' : ' ${d.year}'}';
}

/// "10 AM", "2:30 PM" from 24-hour "HH:MM[:SS]"; '' when it isn't a time
String timeLabel(Object? hhmm) {
  final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(str(hhmm));
  if (m == null) return '';
  final h = int.parse(m[1]!);
  if (h > 23) return '';
  return '${h % 12 == 0 ? 12 : h % 12}${m[2] == '00' ? '' : ':${m[2]}'} ${h < 12 ? 'AM' : 'PM'}';
}

/// "22 Dec 2026" of an ISO moment or a day
String formatDate(Object? v) {
  final day = validDay(v);
  final d = str(v).length > 10 ? parseDate(v) : null;
  final x = d != null ? inIndia(d) : (day.isEmpty ? null : DateTime.parse('${day}T12:00:00Z'));
  return x == null ? '—' : '${x.day} ${_months[x.month - 1]} ${x.year}';
}

/// "22 Dec 2026, 4:30 PM"
String formatDateTime(Object? v) {
  final d = parseDate(v);
  if (d == null) return '—';
  final x = inIndia(d);
  return '${x.day} ${_months[x.month - 1]} ${x.year}, ${timeLabel('${_pad2(x.hour)}:${_pad2(x.minute)}')}';
}

/// "just now", "5 min ago", "3 hr ago", "Yesterday", "14 Oct"
String timeAgo(Object? v, [DateTime? now]) {
  final d = v is DateTime ? v : parseDate(v);
  if (d == null) return '';
  final n = now ?? DateTime.now();
  final mins = n.difference(d).inMinutes;
  if (mins < 1) return 'just now';
  if (mins < 60) return '$mins min ago';
  final day = dayOf(inIndia(d));
  if (day == istToday(n)) return '${mins ~/ 60} hr ago';
  return dayWord(day, istToday(n));
}

// ---- People ----
/// The 10-digit Indian mobile in a phone, or ''
String mobileDigits(Object? phone) {
  final d = str(phone).replaceAll(RegExp(r'\D'), '');
  final ten = d.length > 10 && (d.startsWith('91') || d.startsWith('0')) ? d.substring(d.length - 10) : d;
  return ten.length == 10 ? ten : '';
}

String formatPhone(Object? phone) {
  final m = mobileDigits(phone);
  return m.isEmpty ? str(phone) : '+91 ${m.substring(0, 5)} ${m.substring(5)}';
}

String initials(Object? name) {
  final w = str(name).trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
  if (w.isEmpty) return '';
  return (w.length == 1 ? w[0].substring(0, w[0].length > 1 ? 2 : 1) : w.first[0] + w.last[0]).toUpperCase();
}

/// Images stored as /uploads/... live next to the API: the API URL without its /api/v1 ending. Absolute URLs stay.
String? mediaUrl(Object? path, {String? apiBaseUrl}) {
  final p = str(path);
  if (p.isEmpty) return null;
  if (p.startsWith('http://') || p.startsWith('https://')) return p;
  final base = (apiBaseUrl ?? Server.apiBaseUrl).replaceFirst(RegExp(r'/api(/v\d+)?/?$'), '');
  return '$base${p.startsWith('/') ? '' : '/'}$p';
}
