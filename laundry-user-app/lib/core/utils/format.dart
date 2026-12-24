import '../config/env.dart';

/// The store's currency, as /onboarding/app-config says on the splash screen: '₹', 'AED ', '$'…
String currencySymbol = '₹';
bool get inIndia => currencySymbol == '₹';

/// How phone numbers of the store's country are written: kept without +971 and the 0 in front
class PhoneRule {
  const PhoneRule({this.dial = '91', this.digits = 10, this.mobile = r'[6-9]\d{9}', this.trunk = '', this.example = '', this.groups = const [10], this.flag = '🇮🇳'});

  final String dial;
  final int digits;
  final String mobile;
  final String trunk;
  final String example;
  final List<int> groups;
  final String flag;

  bool get indian => dial == '91';

  static PhoneRule of(Object? json, Object? country) {
    if (json is! Map || json['dial'] == null) return const PhoneRule();
    final code = '${country ?? 'IN'}';
    if ('${json['dial']}' == '91') return const PhoneRule();
    return PhoneRule(
      dial: '${json['dial']}',
      digits: toDouble(json['digits']).toInt(),
      mobile: '${json['mobile']}',
      trunk: '${json['trunk'] ?? ''}',
      example: '${json['example'] ?? ''}',
      groups: [for (final g in json['groups'] as List? ?? const []) toDouble(g).toInt()],
      flag: String.fromCharCodes([for (final c in code.codeUnits) 0x1F1E6 + c - 65]),
    );
  }

  /// The number without the country code or the 0 in front
  String national(String input) {
    final typed = input.trim();
    var d = typed.replaceAll(RegExp(r'\D'), '');
    final abroad = typed.startsWith('+') || d.startsWith('00');
    if (d.startsWith('00')) d = d.substring(2);
    if (d.startsWith(dial) && (abroad || d.length > digits)) d = d.substring(dial.length);
    return trunk.isNotEmpty && d.startsWith(trunk) ? d.substring(trunk.length) : d;
  }

  /// "+91 9876543210", "+971 50 123 4567"
  String label(String phone) {
    if (indian) return '+91 $phone';
    final n = national(phone);
    if (n.length != digits) return phone;
    var at = 0;
    return '+$dial ${[for (final g in groups) n.substring(at, at += g)].join(' ')}';
  }
}

/// Set with the currency on the splash screen; India's until then, and for a server that doesn't say
PhoneRule storePhone = const PhoneRule();
String taxName = 'GST';

/// The emirates of a UAE store. There are no pincodes there: an address has an area, picked from the store's list,
/// and its emirate (the backend keeps them as the pincode and the city). Empty in India.
List<String> storeRegions = const [];
bool get usesAreas => storeRegions.isNotEmpty;

/// ₹120 for whole amounts, ₹99.50 otherwise (in the store's currency).
String rupees(num value) => value == value.roundToDouble() ? '$currencySymbol${value.toInt()}' : '$currencySymbol${value.toStringAsFixed(2)}';

/// Backend numbers arrive as strings ("120.00") or numbers.
double toDouble(Object? value) => value is num ? value.toDouble() : double.tryParse('${value ?? ''}') ?? 0;

/// Images stored as /uploads/... live next to the API: the API URL without its /api/v1 ending, so a path prefix
/// such as https://tallygen.com/nclean is kept. Absolute URLs are used as they are.
String? mediaUrl(String? path, {String apiBaseUrl = Env.apiBaseUrl}) {
  if (path == null || path.isEmpty) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  final base = apiBaseUrl.replaceFirst(RegExp(r'/api(/v\d+)?/?$'), '');
  return '$base${path.startsWith('/') ? '' : '/'}$path';
}
