import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';

/// Checks, sums and request bodies of the business screens, kept apart from the widgets so they can be tested.

num _number(String s) => num.tryParse(s.trim()) ?? 0;
int _whole(String s) => _number(s).toInt();

// ---- Wallet credits ----
/// What stops a credit or debit, or null. [balance] is only needed (and checked) when taking money back.
String? walletProblem({required String amount, required String reason, bool debit = false, double? balance}) {
  if (toPaise(amount) <= 0) return 'Enter an amount above ${currencySymbol}0';
  if (reason.trim().isEmpty) return 'Enter a reason';
  if (debit && balance != null && toPaise(amount) > toPaise(balance)) return 'The wallet only has ${rupees(balance)}';
  return null;
}

/// True when a failed request may still have been carried out: no answer, or an answer from something in front of the
/// server. The server has no protection against repeats, so sending it again could move the money twice.
bool outcomeUnknown(ApiException e) => e.status == null || e.status == 0 || e.status! > 500;

String creditReason(Object? description) => str(description).replaceFirst('Admin Credit: ', '').replaceFirst('Admin Debit: ', '');

// ---- Wallet packages ----
int bonusPaise(Object? pay, Object? credit) => toPaise(credit) - toPaise(pay);

/// Whole percent the customer gets on top
int bonusPercent(Object? pay, Object? credit) {
  final p = toPaise(pay);
  return p <= 0 ? 0 : (bonusPaise(pay, credit) * 100 / p).round();
}

String? packageProblem(String name, String pay, String credit) {
  if (name.trim().isEmpty) return 'Enter a package name';
  if (toPaise(pay) <= 0) return 'Enter what the customer pays';
  if (toPaise(credit) <= 0) return 'Enter what the customer gets';
  if (bonusPaise(pay, credit) < 0) return "The customer can't get less than they pay";
  return null;
}

// ---- Subscription plans ----
/// "/month", "/year", "/7 days"
String planPeriod(Map<String, dynamic> plan) => switch (str(plan['durationType'])) {
      'year' => '/year',
      'days' => '/${plural(toInt(plan['duration']), 'day')}',
      _ => '/month',
    };

String? planProblem({required String name, required String price, required String durationType, required String days, required String discount}) {
  if (name.trim().isEmpty) return 'Enter a plan name';
  if (toPaise(price) <= 0) return 'Enter a price above ${currencySymbol}0';
  if (durationType == 'days' && _whole(days) < 1) return 'Enter how many days the plan lasts';
  if (_number(discount) > 100) return "The discount can't be more than 100%";
  return null;
}

// ---- Promo codes ----
enum PromoStatus {
  active('Active', Tone.green),
  scheduled('Scheduled', Tone.sky),
  expired('Expired', Tone.red),
  usedUp('Used up', Tone.amber),
  off('Off', Tone.slate);

  const PromoStatus(this.label, this.tone);
  final String label;
  final Tone tone;
}

PromoStatus promoStatus(Map<String, dynamic> p, DateTime now) {
  final from = parseDate(p['validFrom']);
  final until = parseDate(p['validUntil']);
  final limit = toInt(p['usageLimit']);
  if (p['isActive'] == false) return PromoStatus.off;
  if (until != null && !until.isAfter(now)) return PromoStatus.expired;
  if (limit > 0 && toInt(p['usedCount']) >= limit) return PromoStatus.usedUp;
  if (from != null && from.isAfter(now)) return PromoStatus.scheduled;
  return PromoStatus.active;
}

/// "25%" or "₹100"
String discountText(Map<String, dynamic> p) => str(p['discountType']) == 'percentage' ? '${trimNum(p['discountValue'])}%' : rupees(p['discountValue']);

/// "5.00" → "5", "7.50" → "7.5"; '' for nothing
String trimNum(Object? v) {
  if (str(v).isEmpty) return '';
  final n = toNum(v);
  return n == n.roundToDouble() ? '${n.round()}' : '$n';
}

String? promoProblem(Map<String, String> f) {
  if (f['code']!.trim().isEmpty) return 'Enter a code';
  if (f['title']!.trim().isEmpty) return 'Enter a title';
  if (_number(f['discountValue']!) <= 0) return 'Enter the discount';
  if (f['discountType'] == 'percentage' && _number(f['discountValue']!) > 100) return "The discount can't be more than 100%";
  return null;
}

/// [untilDay] is sent when editing: the server ignores "valid days" on an update, but takes a new end date.
Map<String, dynamic> promoBody(Map<String, String> f, {required bool newUsersOnly, String? untilDay}) {
  final cap = _number(f['maxDiscount']!);
  final limit = _whole(f['usageLimit']!);
  final perUser = _whole(f['usagePerUser']!);
  return {
    'code': f['code']!.trim().toUpperCase(),
    'title': f['title']!.trim(),
    'description': f['description']!.trim(),
    'discountType': f['discountType'],
    'discountValue': _number(f['discountValue']!),
    'maxDiscount': f['discountType'] == 'percentage' && cap > 0 ? cap : null,
    'minOrderAmount': _number(f['minOrderAmount']!),
    'usageLimit': limit > 0 ? limit : null,
    'usagePerUser': perUser > 0 ? perUser : 1,
    'isNewUserOnly': newUsersOnly,
    if (untilDay == null) 'validDays': f['validDays'],
    if (untilDay != null && untilDay.isNotEmpty) 'validUntil': endOfDay(untilDay),
  };
}

/// The last second of a day in India, as the API takes moments
String endOfDay(String day) => DateTime.parse('${day}T23:59:59$storeOffset').toUtc().toIso8601String();

// ---- Serviceable pincodes ----
String? pincodeProblem({required String pincode, required String city, required String storeId, required String days, required String minOrder}) {
  if (usesAreas) {
    if (pincode.trim().isEmpty) return 'Enter the name of the area';
    if (city.isEmpty) return 'Choose the emirate';
  } else {
    if (!RegExp(r'^\d{6}$').hasMatch(pincode)) return 'The pincode must have 6 digits';
    if (city.trim().isEmpty) return 'Enter the city';
  }
  if (storeId.isEmpty) return 'Choose the store that serves this ${usesAreas ? 'area' : 'pincode'}';
  if (days.isNotEmpty && _whole(days) < 1) return 'Delivery takes at least 1 day';
  if (minOrder.isNotEmpty && _number(minOrder) <= 0) return 'The minimum order must be above ${currencySymbol}0';
  return null;
}

enum AreaFilter { all, off, unassigned }

/// With a store picked: its pincodes, plus those no store serves yet so they can be given to one.
List<Map<String, dynamic>> filterAreas(List<Map<String, dynamic>> all, {String? storeId, String query = '', AreaFilter filter = AreaFilter.all}) {
  final q = query.trim().toLowerCase();
  return [
    for (final a in all)
      if ((storeId == null || a['locationId'] == storeId || a['locationId'] == null) &&
          (filter != AreaFilter.off || a['isActive'] == false) &&
          (filter != AreaFilter.unassigned || a['locationId'] == null) &&
          (q.isEmpty || ['pincode', 'area', 'city', 'state'].any((k) => str(a[k]).toLowerCase().contains(q))))
        a,
  ];
}
