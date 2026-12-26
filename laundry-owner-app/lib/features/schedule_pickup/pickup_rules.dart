import 'dart:convert';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../shared/weight.dart';

/// The rules behind Schedule Pickup's screens, without any widgets.

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // 0 = Sunday, as the API counts
int weekdayOf(String day) => DateTime.parse('${day}T12:00:00Z').weekday % 7;
List<int> toDays(Object? v) => [if (v is List) for (final d in v) toInt(d)]..sort();

String daysText(Object? days) => switch (toDays(days).join(',')) {
      '0,1,2,3,4,5,6' => 'Every day',
      '1,2,3,4,5,6' => 'Mon – Sat',
      '1,2,3,4,5' => 'Mon – Fri',
      '' => 'No days',
      _ => toDays(days).map((d) => weekdays[d]).join(', '),
    };

String timeRange(Object? start, Object? end) => '${timeLabel(start)} – ${timeLabel(end)}';

/// The label the server gives a slot without one: "08:00 AM - 10:00 AM"
String autoSlotLabel(String start, String end) {
  String t(String x) {
    final h = int.parse(x.substring(0, 2));
    return '${(h % 12 == 0 ? 12 : h % 12).toString().padLeft(2, '0')}:${x.substring(3, 5)} ${h < 12 ? 'AM' : 'PM'}';
  }

  return start.length < 5 || end.length < 5 ? '' : '${t(start)} - ${t(end)}';
}

// ---- Calendar ----
enum DayKind { today, tooSoon, closed, opened, weeklyOff, open }

typedef PickupDay = ({String date, DayKind kind, String label, bool beyond, Map<String, dynamic>? own, Map<String, dynamic>? shared});

/// The coming [count] days as customers see them, at one store ([store]) or in general (''). [beyond]: after the
/// booking window. A store's own exception wins over one for all stores.
List<PickupDay> pickupCalendar({required Map<String, dynamic> settings, required List<Map<String, dynamic>> exceptions, String store = '', required int windowDays, int count = 42}) {
  final today = str(settings['today']);
  final first = addDays(today, toInt(settings['minAdvanceDays']));
  final last = addDays(today, windowDays);
  final working = toDays(settings['workingDays']);
  return [
    for (var i = 0; i < count; i++)
      () {
        final date = addDays(today, i);
        final own = store.isEmpty ? null : exceptions.where((x) => x['date'] == date && x['locationId'] == store).firstOrNull;
        final shared = exceptions.where((x) => x['date'] == date && x['locationId'] == null).firstOrNull;
        final x = own ?? shared;
        final reason = str(x?['reason']);
        final (kind, label) = date == today
            ? (DayKind.today, 'Today, no pickups')
            : date.compareTo(first) < 0
                ? (DayKind.tooSoon, 'Too soon')
                : x != null
                    ? (x['isOpen'] == true ? (DayKind.opened, reason.isEmpty ? 'Opened' : reason) : (DayKind.closed, reason.isEmpty ? 'Closed' : reason))
                    : working.contains(weekdayOf(date))
                        ? (DayKind.open, 'Open')
                        : (DayKind.weeklyOff, 'Closed day');
        return (date: date, kind: kind, label: label, beyond: date.compareTo(last) > 0, own: own, shared: shared);
      }(),
  ];
}

// ---- Money ----
/// Pickup + delivery charge of an order under a rule: an example only, the server works out the real one.
double chargeFor(Map<String, dynamic> rule, num subtotal, int pieces) {
  final min = rule['minItemsFree'];
  final below = subtotal < toNum(rule['freeAbove']) || (min != null && pieces < toInt(min));
  return below ? toNum(rule['deliveryCharge']) + toNum(rule['pickupCharge']) : 0;
}

/// Payment in one pill
(String, Tone) paymentPill(Map<String, dynamic> b) {
  if (b['paymentStatus'] == 'paid') return ('Paid', Tone.green);
  if (b['paymentStatus'] == 'refunded') return ('Refunded', Tone.slate);
  final cod = b['paymentMethod'] == 'cod';
  if (toPaise(b['total']) <= 0) return ('${cod ? 'Cash' : 'Online'} · billed after pickup', Tone.slate);
  final due = toPaise(b['total']) - toPaise(b['amountPaid']);
  return due > 0 ? ('${rupees(fromPaise(due))} due', Tone.amber) : ('Payment pending', Tone.amber);
}

/// A bulk pickup is billed between the pickup and the handover, until it is paid
bool canBill(Map<String, dynamic> b) => b['paymentStatus'] != 'paid' && const ['picked_up', 'in_process', 'ready'].contains(b['status']);
bool canAssign(Map<String, dynamic> b) => const ['pending', 'confirmed', 'pickup_scheduled'].contains(b['status']);

/// One counted line of a bill: from the catalogue ([itemId]), or a custom one with its own price.
class BillLine {
  BillLine({this.itemId, this.serviceId, this.service = '', required this.name, required this.price, this.quantity = 1, this.kg = 0, this.pieces = 0, this.edited = false});
  final String? itemId;
  final String? serviceId; // the item is priced by it
  final String service; // its name
  final String name;
  double price; // of 1 kg when it has a weight
  int quantity;
  double kg; // 0: counted, not weighed
  int pieces; // clothes in the weight; 0: not counted
  bool edited; // the price of 1 kg was typed

  int get paise => kg > 0 ? weightPaise(kg, price) : toPaise(price) * quantity;
  // The server prices catalogue items itself
  Map<String, dynamic> get json => itemId != null ? {'itemId': itemId, 'serviceId': ?serviceId, 'quantity': quantity, if (kg > 0) 'kg': kg, if (kg > 0 && pieces > 0) 'pieces': pieces, if (edited) 'price': price} : {'name': name, 'price': price, 'quantity': quantity};
}

// ---- Activity log ----
const activityNames = {
  'settings.update': 'Changed Schedule Pickup settings',
  'slot.create': 'Added a time slot',
  'slot.update': 'Edited a time slot',
  'slot.delete': 'Deleted a time slot',
  'slot_override.create': 'Set capacity for a date',
  'slot_override.update': 'Changed capacity for a date',
  'slot_override.delete': 'Removed date capacity',
  'date_exception.create': 'Added a holiday / date exception',
  'date_exception.update': 'Changed a date exception',
  'date_exception.delete': 'Removed a date exception',
  'charge_rule.create': 'Added a charge rule',
  'charge_rule.update': 'Edited a charge rule',
  'charge_rule.delete': 'Deleted a charge rule',
  'location.pickup_update': "Changed a store's pickup settings",
  'location.slot_capacity': "Changed a store's slot capacity",
  'booking.bill': 'Billed a bulk pickup',
};

const _hidden = {'id', 'createdAt', 'updatedAt', 'updatedBy', 'createdBy', 'timeSlotId', 'sortOrder'};
const _money = {'subtotal', 'deliveryFee', 'discount', 'total', 'freeAbove', 'deliveryCharge', 'pickupCharge'};

String _words(String key) => key == 'locationId' ? 'Store' : humanize(key.replaceAllMapped(RegExp('[A-Z]'), (m) => ' ${m[0]!.toLowerCase()}'));

/// What changed, in words: "Max bookings: 20 → 15". [stores]: id → name.
List<String> activityChanges(Object? before, Object? after, {Map<String, String> stores = const {}}) {
  final a = asMap(before), b = asMap(after);
  String show(String key, Object? v) {
    if (v == null || v == '') return key == 'locationId' ? 'All stores' : '—';
    if (v is bool) return v ? 'Yes' : 'No';
    if (key == 'locationId') return stores[v] ?? 'A store';
    if (key == 'days' || key == 'workingDays') return daysText(v);
    if (_money.contains(key)) return rupees(v);
    if (key.endsWith('Time')) return timeLabel(v);
    if (validDay(v) == v) return formatDate(v);
    return v is Map || v is List ? jsonEncode(v) : '$v';
  }

  // Keys with _ repeat the same value under its database name
  bool shown(String k) => !_hidden.contains(k) && !k.contains('_');
  if (a.isEmpty) return [for (final e in b.entries) if (shown(e.key) && e.value != null && e.value != '') '${_words(e.key)}: ${show(e.key, e.value)}'];
  if (b.isEmpty) {
    final what = [a['label'], a['name'], if (validDay(a['date']).isNotEmpty) formatDate(a['date'])].map(str).where((x) => x.isNotEmpty).firstOrNull;
    return [if (what != null) 'Removed: $what'];
  }
  return [
    for (final k in {...a.keys, ...b.keys})
      if (shown(k) && jsonEncode(a[k]) != jsonEncode(b[k])) '${_words(k)}: ${show(k, a[k])} → ${show(k, b[k])}',
  ];
}
