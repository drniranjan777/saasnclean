import 'package:flutter/material.dart';

import '../../core/config/env.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../shared/weight.dart';

// What an order is, may do next, and how it reads. The same rules as the web dashboard (utils/orderStatus.js and
// pages/orders/*); the server enforces them, these only decide what the app offers.

typedef Order = Map<String, dynamic>;

const statusLabels = {
  'pending': 'Pending',
  'confirmed': 'Confirmed',
  'pickup_scheduled': 'Pickup scheduled',
  'picked_up': 'Picked up',
  'in_process': 'In process',
  'ready': 'Ready',
  'out_for_delivery': 'Out for delivery',
  'delivered': 'Delivered',
  'ready_for_pickup': 'Ready for pickup',
  'collected': 'Collected',
  'cancelled': 'Cancelled',
};
String statusLabel(Object? s) => statusLabels[s] ?? humanize(s);

const transitions = {
  'pending': ['confirmed', 'pickup_scheduled', 'cancelled'],
  'confirmed': ['pickup_scheduled', 'picked_up', 'in_process', 'cancelled'],
  'pickup_scheduled': ['picked_up', 'cancelled'],
  'picked_up': ['in_process', 'cancelled'],
  'in_process': ['ready', 'cancelled'],
  'ready': ['out_for_delivery', 'ready_for_pickup', 'cancelled'],
  'out_for_delivery': ['delivered', 'ready', 'cancelled'],
  'ready_for_pickup': ['collected', 'ready', 'cancelled'],
};

/// The owner's corrections of a mistaken status
const corrections = {
  'delivered': ['out_for_delivery'],
  'collected': ['ready_for_pickup'],
  'ready': ['in_process'],
  'ready_for_pickup': ['ready'],
  'out_for_delivery': ['ready'],
};

const finished = ['delivered', 'collected', 'cancelled'];

/// The six tabs of the Orders board, as on the web dashboard. App orders: New until accepted, then Pickup until the
/// store receives the clothes. Store orders have no pickup: they begin in In progress. Delivered lists today's.
enum Stage {
  fresh('new', 'New', ['pending', 'confirmed'], 'No new orders'),
  pickup('pickup', 'Pickup', ['pickup_scheduled', 'picked_up'], 'Nothing to pick up'),
  progress('progress', 'In progress', ['in_process'], 'Nothing being cleaned right now'),
  ready('ready', 'Ready', ['ready', 'ready_for_pickup'], 'Nothing waiting at the store'),
  out('out', 'Out for delivery', ['out_for_delivery'], 'Nothing out for delivery'),
  delivered('delivered', 'Delivered', ['delivered', 'collected'], 'Nothing handed over today');

  const Stage(this.key, this.label, this.statuses, this.empty);
  final String key; // in links: /orders?stage=new
  final String label;
  final List<String> statuses;
  final String empty;
}

/// Orders per tab, from the server's status counts. A store order not started yet ('confirmed') belongs to In progress;
/// the server counts those in its "accepted" stage. Delivered isn't counted: the counts are not only of today.
Map<Stage, int> stageCounts(Map<String, dynamic> data) {
  final counts = asMap(data['counts']), stages = asMap(data['stages']);
  int n(String s) => toInt(counts[s]);
  final waiting = stages.isEmpty ? 0 : toInt(stages['accepted']) - n('pickup_scheduled') - n('picked_up');
  return {
    Stage.fresh: stages.isEmpty ? n('pending') + n('confirmed') : toInt(stages['new']),
    Stage.pickup: n('pickup_scheduled') + n('picked_up'),
    Stage.progress: n('in_process') + (waiting > 0 ? waiting : 0),
    Stage.ready: n('ready') + n('ready_for_pickup'),
    Stage.out: n('out_for_delivery'),
  };
}

/// What the message after a step calls it
String moveLabel(String to) => to == 'pickup_scheduled' ? 'Order accepted' : statusLabel(to);

bool isOffline(Order o) => o['orderType'] == 'offline';
bool isNew(Order o) => o['status'] == 'pending' || (o['status'] == 'confirmed' && !isOffline(o));
bool isUnbilled(Order o) => o['bookingType'] == 'bulk_pickup' && toNum(o['total']) <= 0;
bool needsReason(String from, String to) => to == 'cancelled' || (to == 'ready' && (from == 'out_for_delivery' || from == 'ready_for_pickup'));

bool mayMove(String? role, Order o, String to) => (transitions[o['status']] ?? const []).contains(to) && canMove(role, str(o['status']), to);

/// Amount still to pay
double balanceDue(Order o) {
  final p = o['balanceDue'] == null ? toPaise(o['total']) - toPaise(o['amountPaid']) : toPaise(o['balanceDue']);
  return p > 0 ? fromPaise(p) : 0;
}

/// Cash still due at the door (same rule as the server's cashDue)
double cashDue(Order o) {
  if (o['paymentStatus'] == 'paid') return 0;
  final paid = toPaise(o['amountPaid']);
  final acceptedUnpaidOnline =
      o['orderType'] == 'online' && const ['card', 'upi'].contains(o['paymentMethod']) && !const ['pending', 'cancelled'].contains(o['status']);
  if (!(o['paymentMethod'] == 'cod' || o['bookingType'] == 'bulk_pickup' || paid > 0 || acceptedUnpaidOnline)) return 0;
  final due = toPaise(o['total']) - paid;
  return due > 0 ? fromPaise(due) : 0;
}

/// GET /bookings/:id keeps the payment position in its own object and the name in the address: put them where the
/// list has them, so one set of widgets shows both.
Order fromDetail(Map<String, dynamic> d) {
  final pay = asMap(d['payment']);
  final a = asMap(d['address']);
  return {
    ...d,
    if (pay.isNotEmpty) ...{'balanceDue': pay['balanceDue'], 'paymentState': pay['paymentState'], 'creditDue': pay['creditDue']},
    if (str(d['customerName']).isEmpty) 'customerName': a['fullName'],
    if (str(d['customerPhone']).isEmpty) 'customerPhone': a['phone'],
  };
}

class PillInfo {
  const PillInfo(this.label, this.tone, [this.icon]);
  final String label;
  final Tone tone;
  final IconData? icon;
}

const _stages = {'cleaning': 'Cleaning', 'ironing': 'Ironing', 'packing': 'Packing', 'received': 'Received', 'done': 'Cleaned'};

PillInfo statusPill(Order o) => switch (o['status']) {
      'pending' => const PillInfo('New', Tone.orange),
      'confirmed' => isOffline(o) ? const PillInfo('Received', Tone.blue) : const PillInfo('New', Tone.orange),
      'pickup_scheduled' when o['pickupStartedAt'] != null => const PillInfo('Out for pickup', Tone.violet),
      'pickup_scheduled' => str(o['driverId']).isEmpty ? const PillInfo('Order accepted', Tone.amber) : const PillInfo('Pickup boy assigned', Tone.blue),
      'picked_up' => const PillInfo('Picked up', Tone.blue),
      'in_process' => PillInfo(_stages[o['processStage']] ?? 'In process', Tone.sky),
      'ready' => const PillInfo('Ready', Tone.green),
      'ready_for_pickup' => const PillInfo('Ready for pickup', Tone.green),
      'out_for_delivery' => const PillInfo('Out for delivery', Tone.violet),
      'delivered' || 'collected' => PillInfo(statusLabel(o['status']), Tone.green),
      'cancelled' => const PillInfo('Cancelled', Tone.red),
      _ => PillInfo(statusLabel(o['status']), Tone.slate),
    };

PillInfo paymentPill(Order o) {
  if (isUnbilled(o)) return const PillInfo('Not billed', Tone.slate, Icons.receipt_outlined);
  final ps = o['paymentStatus'];
  var state = ps == 'paid' ? 'paid' : str(o['paymentState']);
  if (state.isEmpty) state = ps == 'refunded' ? 'refunded' : (toNum(o['amountPaid']) > 0 ? 'partially_paid' : 'unpaid');
  // A cancelled prepaid order refunded to the wallet still looks covered in the ledger
  if (ps == 'refunded' && (state == 'paid' || state == 'overpaid')) state = 'refunded';
  return switch (state) {
    'paid' || 'overpaid' => const PillInfo('Paid', Tone.green, Icons.check_circle_rounded),
    'refunded' => const PillInfo('Refunded', Tone.slate, Icons.undo_rounded),
    'partially_paid' => const PillInfo('Part paid', Tone.amber, Icons.error_rounded),
    _ => const PillInfo('Unpaid', Tone.red, Icons.error_rounded),
  };
}

String customerOf(Order o) {
  final n = str(o['customerName']).trim();
  return n.isNotEmpty ? n : (isOffline(o) ? 'Walk-in customer' : 'Customer');
}

String areaOf(Order o, String store) {
  if (isOffline(o)) return store;
  final area = str(o['area']);
  final city = str(asMap(o['address'])['city']);
  return area.isNotEmpty ? area : (city.isNotEmpty ? city : store);
}

String placeOf(Order o) {
  final a = asMap(o['address']);
  return [a['addressLine'], a['landmark'], if (usesAreas) a['pincode'], a['city'], if (!usesAreas) a['pincode']].map(str).where((s) => s.isNotEmpty).join(', ');
}

/// Pieces on a line, as the store has them: counted on receiving, else at pickup, else ordered
int linePieces(Map<String, dynamic> i) => toInt(i['receivedQuantity'] ?? i['pickupQuantity'] ?? i['quantity']);
int pieceCount(Order o) => asList(o['items']).fold(0, (n, i) => n + linePieces(i));

/// "3 × Shirts, 1 × Saree"
String itemsText(Order o) {
  final totals = <String, int>{}, weighed = <String>[];
  for (final i in asList(o['items'])) {
    final name = str(i['name']).trim().isEmpty ? 'Item' : str(i['name']).trim();
    if (toNum(i['kg']) > 0) {
      weighed.add('${kgText(i['kg'])} $name${piecesText(i['pieces'])}');
      continue;
    }
    totals[name] = (totals[name] ?? 0) + linePieces(i);
  }
  final text = [...weighed, for (final e in totals.entries) if (e.value > 0) '${e.value} × ${e.key}'].join(', ');
  return text.isNotEmpty ? text : (o['bookingType'] == 'bulk_pickup' ? 'Items counted at pickup' : 'No items yet');
}

String serviceTitle(Order o) {
  final names = asList(o['services']).map((s) => str(s['name'])).where((s) => s.isNotEmpty).toList();
  if (names.length > 2) return 'Mixed services';
  if (names.isNotEmpty) return names.join(' + ');
  if (o['bookingType'] == 'bulk_pickup') return 'Bulk pickup';
  return '';
}

class DateInfo {
  const DateInfo(this.text, this.icon, {this.overdue = false, this.missing = false});
  final String text;
  final IconData icon;
  final bool overdue;
  final bool missing;
}

/// The date that matters where the order is now: its pickup, when it's due, collected or delivered. Null when finished.
DateInfo? dateLine(Order o, [DateTime? now]) {
  final s = o['status'];
  final offline = isOffline(o);
  final String kind;
  if (!offline && const ['pending', 'confirmed', 'pickup_scheduled'].contains(s)) {
    kind = 'Pickup';
  } else if (const ['picked_up', 'in_process'].contains(s) || (s == 'confirmed' && offline)) {
    kind = 'Due';
  } else if ((s == 'ready' && offline) || s == 'ready_for_pickup') {
    kind = 'Collection';
  } else if (s == 'ready' || s == 'out_for_delivery') {
    kind = 'Delivery';
  } else {
    return null;
  }
  final pickup = kind == 'Pickup';
  final slot = asMap(o['timeSlot']);
  final icon = pickup ? Icons.local_shipping_outlined : Icons.event_outlined;
  final day = validDay(pickup ? o['pickupDate'] : o['estimatedDeliveryDate']);
  if (day.isEmpty) return DateInfo(pickup ? 'No pickup date set' : 'No due date set', icon, missing: true);
  final raw = str(pickup ? slot['startTime'] : o['dueTime']);
  final label = timeLabel(raw);
  final time = label.isEmpty ? '' : raw.substring(0, 5).padLeft(5, '0');
  final text = label.isNotEmpty ? label : (pickup ? str(slot['label']).split(' - ').first.trim() : '');
  final today = istToday(now);
  final overdue = day.compareTo(today) < 0 || (day == today && time.isNotEmpty && time.compareTo(istNowTime(now)) < 0);
  final word = dayWord(day, today);
  final lower = const ['Today', 'Tomorrow', 'Yesterday'].contains(word) ? word.toLowerCase() : word;
  return DateInfo('$kind $lower${text.isEmpty ? '' : ', $text'}', icon, overdue: overdue);
}

/// Steps the customer is told about when an order reaches them
bool tellsCustomer(Order o) => !const ['pending', 'cancelled'].contains(o['status']);

/// What to write to the customer: their invoice's link when the order has one (the server gives it), and where the order
/// is now. Dates already past are left out.
String customerMessage(Order o, String store) {
  final name = str(o['customerName']).trim();
  final number = o['orderNumber'], invoice = str(o['invoiceUrl']);
  final order = 'your order ($number)', clothes = 'your clothes (order $number)';
  final shop = store.isEmpty || store == 'All stores' ? 'our store' : store;
  final today = istToday();
  String day(Object? v) {
    final d = validDay(v);
    return d.isEmpty || d.compareTo(today) < 0 ? '' : formatDate(d).replaceFirst(' ${today.substring(0, 4)}', '');
  }

  String pickup() {
    final d = day(o['pickupDate']), slot = asMap(o['timeSlot']);
    if (d.isEmpty) return '';
    final from = timeLabel(slot['startTime']), to = timeLabel(slot['endTime']);
    final time = from.isEmpty ? str(slot['label']) : (to.isEmpty ? from : '$from - $to');
    return ' Pickup: $d${time.isEmpty ? '' : ', $time'}.';
  }

  String due(String word) {
    final d = day(o['estimatedDeliveryDate']), time = timeLabel(o['dueTime']);
    return d.isEmpty ? '' : ' $word $d${time.isEmpty ? '' : ', $time'}.';
  }

  String total() {
    if (isUnbilled(o)) return '';
    final left = o['paymentStatus'] == 'paid' ? 0.0 : balanceDue(o);
    return ' Total: ${rupees(o['total'])}${left <= 0 ? ' (paid)' : (toPaise(left) < toPaise(o['total']) ? ', to pay: ${rupees(left)}' : '')}.';
  }

  String letter(List<String> parts) => ['Dear ${name.isEmpty ? 'Customer' : name},', ...parts, 'Thanks\n${Server.name}'].join('\n\n');
  // The clothes are at the store: this is about the bill
  final received = o['status'] == 'picked_up' || o['status'] == 'in_process' || (o['status'] == 'confirmed' && isOffline(o));
  if (invoice.isNotEmpty && received) {
    return letter([
      'Thanks for your recent order ($number). Please click on the link to download your invoice:\n$invoice',
      'We will inform you in case the order is updated after store inspection.',
    ]);
  }

  final text = switch (o['status']) {
    'confirmed' => isOffline(o) ? 'we have received $clothes.${due('Expected by')}' : 'we have received $order.${pickup()}',
    'pickup_scheduled' when o['pickupStartedAt'] != null => 'our pickup partner is on the way to collect $clothes.',
    'pickup_scheduled' => '$order is accepted.${pickup()}',
    'picked_up' => 'we have collected $clothes.${due('Expected by')}',
    'in_process' => '$clothes are being cleaned.${due('Expected by')}',
    'ready' when !isOffline(o) => '$clothes are cleaned and ready. We will deliver them soon.${total()}',
    'ready' || 'ready_for_pickup' => '$clothes are ready to collect at $shop.${total()}',
    'out_for_delivery' => '$clothes are on the way to you.${total()}',
    'delivered' => '$clothes are delivered. Thank you!',
    'collected' => '$clothes are handed over. Thank you!',
    _ => 'this message is about $order.',
  };
  return letter([
    '${text[0].toUpperCase()}${text.substring(1)}',
    if (invoice.isNotEmpty) 'Please click on the link to download your invoice:\n$invoice',
  ]);
}

/// WhatsApp at the customer with that message written; staff press Send themselves. '' without a mobile number.
String whatsappLink(Order o, String store) {
  final m = mobileDigits(o['customerPhone']);
  return m.isEmpty ? '' : 'https://wa.me/${waNumber(m)}?text=${Uri.encodeComponent(customerMessage(o, store))}';
}

/// The bill's lines, adding up to the total as the server works it out
({List<(String, String)> lines, String note}) priceSummary(Order o) {
  final subtotal = toPaise(o['subtotal']), discount = toPaise(o['discount']), fee = toPaise(o['deliveryFee']), gst = toPaise(o['gstAmount']);
  final rest = toPaise(o['total']) - (subtotal - discount + fee);
  // GST on top when that explains the total better than GST inside the prices; what's left is the round-off
  final added = gst > 0 && (rest - gst).abs() < rest.abs();
  final other = rest - (added ? gst : 0);
  final rate = toNum(o['gstRate']);
  final gstLabel = rate > 0 ? '${storeTax.name} (${rate == rate.roundToDouble() ? rate.toInt() : rate}%)' : storeTax.name;
  String t(int p) => rupees(fromPaise(p), exact: true);
  return (
    lines: [
      ('Subtotal', t(subtotal)),
      if (discount > 0) ('Discount', t(-discount)),
      if (fee > 0) ('Pickup & delivery', t(fee)),
      if (added) (gstLabel, t(gst)),
      if (other != 0) (other.abs() < 100 ? 'Round off' : 'Adjustment', t(other)),
    ],
    note: gst > 0 && !added ? 'Includes $gstLabel ${t(gst)}' : '',
  );
}

// ---- What can be done with an order ----
enum Act {
  assign, bill, collectCounter, deliver, schedule, history, correct, cancel, backToReady, // open a sheet
  move, // just a status change
  startPickup, // the pickup boy left to collect it
  garments, receive, call, whatsapp,
}

class OrderAction {
  const OrderAction(this.act, this.label, this.icon, {this.to, this.danger = false});
  final Act act;
  final String label;
  final IconData icon;
  final String? to; // the new status, for moves
  final bool danger;
  String get key => '${act.name}:${to ?? ''}';
}

OrderAction? _move(String? role, Order o, String to, String label, IconData icon) => mayMove(role, o, to) ? OrderAction(Act.move, label, icon, to: to) : null;

/// The one main next step for this role, or null
OrderAction? mainAction(Order o, String? role) {
  final s = o['status'];
  final offline = isOffline(o);
  final hasDriver = str(o['driverId']).isNotEmpty;
  final billFirst = isUnbilled(o) && can(role, Cap.billing) && const ['picked_up', 'in_process', 'ready'].contains(s)
      ? const OrderAction(Act.bill, 'Bill items', Icons.calculate_outlined)
      : null;
  if (isNew(o)) {
    if (!can(role, Cap.ordersAccept)) return null;
    // An order whose online payment isn't done opens the sheet, which says so; the pickup boy can be chosen later
    return hasDriver || s != 'pending' ? _move(role, o, 'pickup_scheduled', 'Accept order', Icons.check_rounded) : const OrderAction(Act.assign, 'Accept order', Icons.check_rounded);
  }
  switch (s) {
    case 'pickup_scheduled':
      if (!can(role, Cap.ordersAccept)) return null;
      if (!offline && !hasDriver) return const OrderAction(Act.assign, 'Assign pickup boy', Icons.person_add_alt_1_rounded);
      // (servers before "out for pickup" don't send the field)
      if (!offline && o.containsKey('pickupStartedAt') && o['pickupStartedAt'] == null) {
        return const OrderAction(Act.startPickup, 'Out for pickup', Icons.two_wheeler_rounded);
      }
      return _move(role, o, 'picked_up', 'Mark picked up', Icons.inventory_2_rounded);
    case 'picked_up' when !offline && str(o['verificationStatus']).isEmpty && can(role, Cap.receiving):
      return const OrderAction(Act.receive, 'Receive clothes', Icons.move_to_inbox_rounded); // the count moves it to In progress
    case 'picked_up' || 'confirmed':
      return _move(role, o, 'in_process', 'Start cleaning', Icons.play_arrow_rounded);
    case 'in_process':
      return billFirst ?? _move(role, o, 'ready', 'Mark ready', Icons.done_all_rounded);
    case 'out_for_delivery':
      return can(role, Cap.ordersHandover) ? const OrderAction(Act.deliver, 'Mark delivered', Icons.check_circle_outline_rounded) : null;
    case 'ready' when !offline:
      return billFirst ?? _move(role, o, 'out_for_delivery', 'Send for delivery', Icons.local_shipping_rounded);
    case 'ready' || 'ready_for_pickup':
      if (!can(role, Cap.ordersHandover)) return null;
      if (billFirst != null) return billFirst;
      final due = balanceDue(o);
      return OrderAction(Act.collectCounter, due > 0 ? 'Collect ${rupees(due)}' : 'Hand over', due > 0 ? Icons.payments_rounded : Icons.shopping_bag_rounded);
  }
  return null;
}

/// Everything else this role can do with the order, without repeating the main step. Cancelling comes last.
List<OrderAction> otherActions(Order o, String? role) {
  final s = str(o['status']);
  final offline = isOffline(o);
  final done = finished.contains(s);
  final hasDriver = str(o['driverId']).isNotEmpty;
  final prePickup = !offline && const ['pending', 'confirmed', 'pickup_scheduled'].contains(s);
  final canAssign = offline ? const ['ready', 'out_for_delivery'].contains(s) : !done && s != 'ready_for_pickup';
  final phone = mobileDigits(o['customerPhone']).isNotEmpty && can(role, Cap.customersView);
  final main = mainAction(o, role);

  final all = <OrderAction?>[
    if (phone) ...const [OrderAction(Act.call, 'Call', Icons.call_rounded), OrderAction(Act.whatsapp, 'WhatsApp', Icons.chat_rounded)],
    if (s != 'cancelled')
      OrderAction(Act.garments, can(role, Cap.billing) ? (done ? 'Bill & invoice' : 'Garments & bill') : 'Garments & tags', Icons.receipt_long_rounded),
    // Other ways on from here
    if (s == 'pending') _move(role, o, 'confirmed', 'Confirm (payment sorted)', Icons.check_rounded),
    if (s == 'confirmed' && !offline) ...[
      _move(role, o, 'picked_up', 'Customer dropped off', Icons.inventory_2_outlined),
      _move(role, o, 'in_process', 'Start cleaning', Icons.play_arrow_rounded),
    ],
    if (s == 'pickup_scheduled') _move(role, o, 'picked_up', 'Mark picked up', Icons.inventory_2_outlined),
    if (s == 'picked_up') _move(role, o, 'in_process', 'Start cleaning', Icons.play_arrow_rounded),
    if (s == 'in_process') _move(role, o, 'ready', 'Mark ready', Icons.done_all_rounded),
    if (s == 'ready') ...[
      _move(role, o, 'ready_for_pickup', offline ? 'Ready for pickup' : 'Ready for pickup at shop', Icons.storefront_rounded),
      _move(role, o, 'out_for_delivery', 'Send for delivery', Icons.local_shipping_outlined),
    ],
    if (const ['out_for_delivery', 'ready_for_pickup'].contains(s) && mayMove(role, o, 'ready'))
      OrderAction(Act.backToReady, s == 'out_for_delivery' ? 'Not delivered (back to Ready)' : 'Deliver instead (back to Ready)', Icons.undo_rounded, to: 'ready'),
    // A count: do it, look at it, or approve the difference
    if (can(role, Cap.receiving) && !offline)
      if (o['verificationStatus'] == 'discrepancy' && !done && can(role, Cap.receivingApprove))
        const OrderAction(Act.receive, 'Approve count', Icons.rule_rounded)
      else if (str(o['verificationStatus']).isNotEmpty && s != 'cancelled')
        const OrderAction(Act.receive, 'Receiving record', Icons.fact_check_outlined)
      else if (const ['picked_up', 'in_process'].contains(s))
        const OrderAction(Act.receive, 'Receive at store', Icons.move_to_inbox_rounded),
    if (can(role, Cap.billing) && o['bookingType'] == 'bulk_pickup' && o['paymentStatus'] != 'paid' && const ['picked_up', 'in_process', 'ready'].contains(s))
      OrderAction(Act.bill, isUnbilled(o) ? 'Bill items' : 'Edit bill', Icons.calculate_outlined),
    if (canAssign && can(role, prePickup ? Cap.ordersAccept : Cap.ordersHandover))
      OrderAction(
        Act.assign,
        prePickup ? (hasDriver ? 'Change pickup boy' : (s == 'pickup_scheduled' ? 'Assign pickup boy' : 'Accept & assign pickup boy')) : (hasDriver ? 'Change delivery partner' : 'Assign delivery partner'),
        Icons.person_add_alt_1_outlined,
      ),
    if (can(role, Cap.ordersSchedule) && !done) const OrderAction(Act.schedule, 'Edit dates', Icons.edit_calendar_rounded),
    const OrderAction(Act.history, 'Order history', Icons.history_rounded),
    if (can(role, Cap.ordersCorrect) && corrections.containsKey(s)) const OrderAction(Act.correct, 'Correct status', Icons.edit_rounded),
    if (!done && mayMove(role, o, 'cancelled')) const OrderAction(Act.cancel, 'Cancel order', Icons.close_rounded, to: 'cancelled', danger: true),
  ];
  final seen = <String>{?main?.key};
  return [for (final a in all) if (a != null && seen.add(a.key)) a];
}

/// Milestones for the tracker on the order page: (label, icon) and how many are behind it. Null when cancelled.
({List<(String, IconData)> steps, int at})? progressOf(Order o) {
  final s = o['status'];
  if (s == 'cancelled') return null;
  if (isOffline(o)) {
    return (
      steps: const [('Billed', Icons.receipt_long_rounded), ('Cleaning', Icons.local_laundry_service_rounded), ('Ready', Icons.checkroom_rounded), ('Handed over', Icons.shopping_bag_rounded)],
      at: switch (s) { 'in_process' => 1, 'ready' || 'ready_for_pickup' || 'out_for_delivery' => 2, 'delivered' || 'collected' => 3, _ => 0 },
    );
  }
  final shop = s == 'ready_for_pickup' || s == 'collected';
  return (
    steps: [
      const ('Placed', Icons.receipt_long_rounded),
      const ('Picked up', Icons.inventory_2_rounded),
      const ('Cleaning', Icons.local_laundry_service_rounded),
      const ('Ready', Icons.checkroom_rounded),
      shop ? const ('Collected', Icons.shopping_bag_rounded) : const ('Delivered', Icons.local_shipping_rounded),
    ],
    at: switch (s) { 'picked_up' => 1, 'in_process' => 2, 'ready' || 'ready_for_pickup' || 'out_for_delivery' => 3, 'delivered' || 'collected' => 4, _ => 0 },
  );
}

/// A key for one payment: the same on every retry, so the server records it once
String newRequestKey() => '${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}-${identityHashCode(Object()).toRadixString(36)}';
