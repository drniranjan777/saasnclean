import 'dart:math' as math;

import '../../core/utils/format.dart';
import '../shared/weight.dart';

// The counter bill's rules, without screens or requests: the same as the dashboard's billMath.js. Amounts are in whole
// paise; the server's figures are the ones that count and these must show the same.

const maxGarments = 200;
const maxPrice = 100000;
const maxCopies = 50;

/// What the API stores → (name on screen, what the invoice shows without a reference)
const paymentMethods = {'cod': ('Cash', 'Cash'), 'upi': ('UPI', 'UPI'), 'card': ('Card', 'Card'), 'wallet': ('Pay later', 'Pay Later')};
const garmentColours = ['White', 'Black', 'Blue', 'Red', 'Green', 'Yellow', 'Pink', 'Gray', 'Brown', 'Navy', 'Beige', 'Multi'];
const garmentSizes = ['S', 'M', 'L', 'XL', 'XXL'];

/// One piece of clothing on the bill. [price] and [discount] in rupees.
class Garment {
  const Garment({
    this.key = 0, this.itemId, required this.name, this.imageUrl, this.serviceId, required this.price, this.discount = 0, //
    this.color = '', this.size = '', this.remarks = '', this.priceEdited = false, this.printedSeq, this.kg = 0, this.kgRate, this.pieces = 0,
  });

  /// The same clothes at this weight: the price is worked out from the price of 1 kg
  Garment weighed(double kg, double rate, [int pieces = 0]) => copyWith(kg: kg, kgRate: rate, pieces: pieces, price: fromPaise(weightPaise(kg, rate)));
  final int key;
  final String? itemId; // null: a custom garment
  final String name;
  final String? imageUrl;
  final String? serviceId;
  final double price;
  final double discount;
  final String color;
  final String size;
  final String remarks;
  final bool priceEdited; // set by hand: another service must not change it
  final int? printedSeq; // the number on its printed tag
  final double kg; // 0: not billed by weight
  final double? kgRate; // the price of 1 kg; [price] is for the whole weight
  final int pieces; // clothes in the weight; 0: not counted

  Garment copyWith({int? key, String? serviceId, double? price, double? discount, String? color, String? size, String? remarks, bool? priceEdited, double? kg, double? kgRate, int? pieces, int? Function()? printedSeq}) => Garment(
        key: key ?? this.key,
        itemId: itemId,
        name: name,
        imageUrl: imageUrl,
        serviceId: serviceId ?? this.serviceId,
        price: price ?? this.price,
        discount: discount ?? this.discount,
        color: color ?? this.color,
        size: size ?? this.size,
        remarks: remarks ?? this.remarks,
        priceEdited: priceEdited ?? this.priceEdited,
        printedSeq: printedSeq == null ? this.printedSeq : printedSeq(),
        kg: kg ?? this.kg,
        kgRate: kgRate ?? this.kgRate,
        pieces: pieces ?? this.pieces,
      );

  int get amount => math.max(0, toPaise(price) - toPaise(discount));

  /// Garments that are alike share one row; each weight has its own
  String get kind => [itemId ?? '', name, serviceId ?? '', toPaise(price), toPaise(discount), color, size, remarks, if (kg > 0) key].join('\u0001');
}

class Draft {
  const Draft({required this.id, required this.orderNumber, required this.holder});
  factory Draft.of(Map<String, dynamic> d) => Draft(id: str(d['id']), orderNumber: str(d['orderNumber']), holder: str(d['holder']));
  final String id;
  final String orderNumber;
  final String holder; // proves to the server that this phone has the bill
}

/// Something about the bill that the counter must know. [closed]: saved or taken over elsewhere, nothing more to do here.
typedef Notice = ({String message, bool closed, String? orderId});

class Bill {
  const Bill({
    this.no = 1, this.storeId, this.garments = const [], this.name = '', this.phone = '', this.userId, this.note = '', //
    this.percent = false, this.discount = '', this.method = 'cod', this.reference = '', this.advance = '', this.ready,
    this.draft, this.printed = const {}, this.notice, this.saved, this.busy = '',
  });
  final int no; // tells a late answer which bill it was for
  final String? storeId; // the store it is made in, from the first garment on
  final List<Garment> garments;
  final String name, phone;
  final String? userId;
  final String note;
  final bool percent;
  final String discount, method, reference, advance; // as typed
  final (String, String)? ready; // (date, time); null: tomorrow 6 PM; ('', '') no date
  final Draft? draft;
  final Set<int> printed; // every tag number printed, also of garments taken off since
  final Notice? notice;
  final Map<String, dynamic>? saved; // the order just made
  final String busy; // hold | tags | save | resume | clear, or ''

  bool get isEmpty => garments.isEmpty;
  bool get closed => notice?.closed ?? false;
  bool get locked => busy.isNotEmpty && busy != 'tags';
  (String, String) get due => ready ?? (addDays(istToday(), 1), '18:00');

  Bill copyWith({
    int? no, String? Function()? storeId, List<Garment>? garments, String? name, String? phone, String? Function()? userId, String? note, bool? percent, //
    String? discount, String? method, String? reference, String? advance, (String, String)? Function()? ready, Draft? Function()? draft, Set<int>? printed,
    Notice? Function()? notice, Map<String, dynamic>? Function()? saved, String? busy,
  }) =>
      Bill(
        no: no ?? this.no,
        storeId: storeId == null ? this.storeId : storeId(),
        garments: garments ?? this.garments,
        name: name ?? this.name,
        phone: phone ?? this.phone,
        userId: userId == null ? this.userId : userId(),
        note: note ?? this.note,
        percent: percent ?? this.percent,
        discount: discount ?? this.discount,
        method: method ?? this.method,
        reference: reference ?? this.reference,
        advance: advance ?? this.advance,
        ready: ready == null ? this.ready : ready(),
        draft: draft == null ? this.draft : draft(),
        printed: printed ?? this.printed,
        notice: notice == null ? this.notice : notice(),
        saved: saved == null ? this.saved : saved(),
        busy: busy ?? this.busy,
      );

  /// What of the bill is kept on the server; the same text means nothing to save
  Object get content => (garments, name, phone, userId, note, percent, discount, method, reference, advance, ready, printed.length);
}

/// Totals in paise
class Totals {
  const Totals({required this.subtotal, required this.discount, required this.tax, required this.rate, required this.inclusive, required this.roundOff, required this.total});
  final int subtotal, discount, tax, roundOff, total;
  final double rate;
  final bool inclusive;
}

/// [config]: the answer of GET /admin/pos/config. Inclusive GST is inside the total, exclusive GST comes on top, then
/// the total is rounded when the store does so.
Totals billTotals(Bill b, Map<String, dynamic> config) {
  final subtotal = b.garments.fold(0, (n, g) => n + g.amount);
  final typed = toNum(b.discount) < 0 ? 0.0 : toNum(b.discount);
  final off = b.percent ? (subtotal * typed / 100).round() : toPaise(typed);
  final discount = off > subtotal ? subtotal : off;
  final net = subtotal - discount;
  final gst = asMap(config['gst']);
  final rate = gst['enabled'] == true ? toNum(gst['rate']) : 0.0;
  final inclusive = gst['type'] == 'inclusive';
  final tax = rate <= 0 || net <= 0 ? 0 : (inclusive ? net - (net * 100 / (100 + rate)).round() : (net * rate / 100).round());
  final exact = inclusive ? net : net + tax;
  final total = config['roundOff'] == true ? (exact / 100).round() * 100 : exact;
  return Totals(subtotal: subtotal, discount: discount, tax: tax, rate: rate, inclusive: inclusive, roundOff: total - exact, total: total);
}

/// Each garment's number within the order. A printed tag keeps its number; the others get the lowest numbers never
/// printed, so printing one tag doesn't move the rest and no number is ever on two garments.
List<int> sequencesOf(List<Garment> garments, Set<int> printed) {
  final taken = {...printed, for (final g in garments) ?g.printedSeq};
  var next = 0;
  return [
    for (final g in garments)
      g.printedSeq ??
          () {
            do {
              next++;
            } while (taken.contains(next));
            return next;
          }(),
  ];
}

String _cut(String v, int max) {
  final t = v.trim();
  return t.length > max ? t.substring(0, max) : t;
}

/// The bill as a draft keeps it
Map<String, dynamic> draftBill(Bill b) {
  final seqs = sequencesOf(b.garments, b.printed);
  final (date, time) = b.due;
  final off = toNum(b.discount);
  return {
    'garments': [
      for (final (i, g) in b.garments.indexed)
        {
          'seq': seqs[i],
          'itemId': g.itemId,
          'name': _cut(g.name, 120),
          'serviceId': g.serviceId,
          'price': g.price,
          'discount': g.discount,
          'color': _cut(g.color, 60),
          'size': _cut(g.size, 30),
          'remarks': _cut(g.remarks, 255),
          if (g.kg > 0) ...{'kg': g.kg, 'kgRate': g.kgRate, if (g.pieces > 0) 'pieces': g.pieces},
          if (g.priceEdited) 'priceEdited': true,
        },
    ],
    'customer': {'name': _cut(b.name, 120), 'phone': b.phone, 'userId': b.userId},
    'note': _cut(b.note, 500),
    'discount': {'type': b.percent ? 'percent' : 'amount', 'value': b.percent && off > 100 ? 100 : off},
    'payment': {'method': b.method, 'detail': _cut(b.reference, 120), 'advance': toNum(b.advance)},
    'ready': {'date': date.isEmpty ? null : date, 'time': date.isEmpty || time.isEmpty ? null : time},
    'serviceId': null,
  };
}

String _typed(Object? v) {
  final n = toNum(v);
  return n <= 0 ? '' : (n == n.roundToDouble() ? '${n.toInt()}' : '$n');
}

/// A draft from the server → the bill on screen. [pictures]: item id → photo.
Bill billFromDraft(Map<String, dynamic> d, {Map<String, String?> pictures = const {}}) {
  final b = asMap(d['bill']);
  final printed = {for (final n in (d['printedTags'] as List? ?? const [])) toInt(n)}..remove(0);
  final c = asMap(b['customer']), pay = asMap(b['payment']), ready = asMap(b['ready']), off = asMap(b['discount']);
  return Bill(
    garments: [
      for (final (i, g) in asList(b['garments']).indexed)
        Garment(
          key: i + 1,
          itemId: g['itemId'] as String?,
          name: str(g['name']),
          imageUrl: pictures[g['itemId']],
          serviceId: g['serviceId'] as String?,
          price: toNum(g['price']),
          discount: toNum(g['discount']),
          color: str(g['color']),
          size: str(g['size']),
          remarks: str(g['remarks']),
          kg: toNum(g['kg']),
          pieces: toInt(g['pieces']),
          kgRate: g['kgRate'] == null ? null : toNum(g['kgRate']),
          priceEdited: g['priceEdited'] == true,
          printedSeq: printed.contains(toInt(g['seq'])) ? toInt(g['seq']) : null,
        ),
    ],
    printed: printed,
    name: str(c['name']),
    phone: str(c['phone']),
    userId: c['userId'] as String?,
    note: str(b['note']),
    percent: off['type'] == 'percent',
    discount: _typed(off['value']),
    method: paymentMethods.containsKey(pay['method']) ? str(pay['method']) : 'cod',
    reference: str(pay['detail']),
    advance: _typed(pay['advance']),
    ready: (str(ready['date']), str(ready['date']).isEmpty ? '' : timeOf(ready['time'])),
    draft: Draft.of(d),
  );
}

/// "18:00:00" → "18:00"
String timeOf(Object? v) => str(v).length > 5 ? str(v).substring(0, 5) : str(v);

/// Body of create-order, without the keys that guard against saving twice
Map<String, dynamic> orderPayload(Bill b, Totals t) {
  final seqs = sequencesOf(b.garments, b.printed);
  final later = b.method == 'wallet';
  final (date, time) = b.due;
  final ref = b.method == 'upi' || b.method == 'card' ? _cut(b.reference, 100) : '';
  final shown = paymentMethods[b.method]!.$2;
  return {
    'locationId': b.storeId,
    'customerName': _cut(b.name, 120),
    'customerPhone': b.phone,
    'customerNote': _cut(b.note, 500),
    'garments': [
      for (final (i, g) in b.garments.indexed)
        {
          'itemId': ?g.itemId,
          'name': _cut(g.name, 120),
          'serviceId': ?g.serviceId,
          'price': g.price,
          if (g.kg > 0) ...{'kg': g.kg, 'kgRate': g.kgRate, if (g.pieces > 0) 'pieces': g.pieces},
          if (g.discount > 0) 'discount': g.discount,
          if (g.color.isNotEmpty) 'color': _cut(g.color, 60),
          if (g.size.isNotEmpty) 'size': _cut(g.size, 30),
          if (g.remarks.isNotEmpty) 'remarks': _cut(g.remarks, 255),
          'sequence': seqs[i],
        },
    ],
    'discount': fromPaise(t.discount),
    'paymentMethod': b.method,
    'paymentMethodDetail': ref.isEmpty ? shown : '$shown - $ref',
    'paymentStatus': later ? 'pending' : 'paid',
    if (later && toPaise(b.advance) > 0) 'amountReceived': toNum(b.advance),
    'expectedDeliveryDate': date.isEmpty ? null : date,
    'dueTime': date.isEmpty || time.isEmpty ? null : time,
  };
}

/// The first thing that stops the bill from being saved, or null
({String field, String message})? billProblem(Bill b, Totals t, List<Map<String, dynamic>> services, String today) {
  if (b.isEmpty) return (field: 'garments', message: 'Add at least one garment');
  if (b.name.trim().isEmpty && b.phone.isEmpty) return (field: 'customer', message: 'Add the customer first');
  if (b.name.trim().isEmpty) return (field: 'customer', message: "Enter the customer's name");
  if (!isCounterPhone(b.phone)) return (field: 'customer', message: phoneNeeded('Enter a 10-digit phone number'));
  final gone = services.isEmpty ? null : b.garments.where((g) => g.serviceId != null && !services.any((s) => s['id'] == g.serviceId)).firstOrNull;
  if (gone != null) return (field: 'garments', message: 'The service of ${gone.name} is no longer offered. Choose another one for it.');
  if (b.percent && toNum(b.discount) > 100) return (field: 'discount', message: 'The discount can be at most 100%');
  if (b.due.$1.isNotEmpty && b.due.$1.compareTo(today) < 0) return (field: 'ready', message: 'The due date has passed. Choose a new one.');
  if (b.method == 'wallet' && toPaise(b.advance) > t.total) return (field: 'advance', message: 'The advance is more than the total');
  return null;
}

/// The item has no price of its own: each service has one for it
bool byService(Map<String, dynamic> item) => item['servicePricesOnly'] == true;

/// An item's price for a service: the service's own price, else the item's. null: this service isn't offered for it, or
/// its price isn't set yet ([priceNotSet]).
double? priceFor(Map<String, dynamic> item, Map<String, dynamic>? service) {
  final own = asMap(asMap(service?['prices'])[item['id']]);
  if (own.isEmpty) return byService(item) ? null : toNum(item['price']);
  return own['isAvailable'] == false ? null : toNum(own['price']);
}

/// The store does this item with this service, but nobody has set the price: the server refuses to bill it
bool priceNotSet(Map<String, dynamic> item, Map<String, dynamic>? service) {
  final own = asMap(asMap(service?['prices'])[item['id']]);
  return own.isEmpty ? byService(item) : own['notSet'] == true;
}

/// Items matching what was typed, best first: exact, starts with, a word starts with, contains, initials, category
List<Map<String, dynamic>> findItems(List<Map<String, dynamic>> items, String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return items;
  int? rank(Map<String, dynamic> i) {
    final n = str(i['name']).toLowerCase();
    final words = n.split(RegExp(r'[^a-z0-9]+')).where((w) => w.isNotEmpty);
    if (n == q) return 0;
    if (n.startsWith(q)) return 1;
    if (words.any((w) => w.startsWith(q))) return 2;
    if (n.contains(q)) return 3;
    if (words.map((w) => w[0]).join().startsWith(q)) return 4;
    return '${asMap(i['subCategory'])['name']} ${i['categoryName']}'.toLowerCase().contains(q) ? 5 : null;
  }

  final found = [for (final (at, i) in items.indexed) if (rank(i) case final r?) (r, at, i)];
  found.sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
  return [for (final f in found) f.$3];
}
