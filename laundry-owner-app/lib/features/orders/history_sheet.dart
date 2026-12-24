import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'order_logic.dart';

final _eventsProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, id) async => (await ref.watch(apiProvider).get('/admin/bookings/$id/events')).map);

Future<void> showOrderHistory(BuildContext context, String id, String number) => showSheetWidget<void>(context, _HistorySheet(id: id, number: number));

/// Everything that happened to an order, oldest first: who, when and why
class _HistorySheet extends ConsumerWidget {
  const _HistorySheet({required this.id, required this.number});
  final String id;
  final String number;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(_eventsProvider(id));
    final b = asMap(v.value?['booking']);
    final events = asList(v.value?['events']).reversed.toList();
    return SheetFrame(title: 'Order history', subtitle: '#$number', children: [
      if (v.hasError && !v.hasValue)
        Banner2(ApiException.from(v.error!).message, tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(_eventsProvider(id)))
      else if (!v.hasValue)
        const SizedBox(height: 160, child: Center(child: CircularProgressIndicator()))
      else
        Column(children: [
          _Row(
            icon: Icons.shopping_bag_rounded,
            tone: Tone.blue,
            title: 'Order placed',
            lines: [b['orderType'] == 'offline' ? 'Billed at the store' : (b['bookingType'] == 'bulk_pickup' ? 'Bulk pickup from the customer app' : 'From the customer app')],
            when: formatDateTime(b['createdAt']),
            last: events.isEmpty,
          ),
          for (final (i, e) in events.indexed) _eventRow(e, last: i == events.length - 1),
        ]),
    ]);
  }

  Widget _eventRow(Map<String, dynamic> e, {required bool last}) {
    final d = describeEvent(e);
    final actor = asMap(e['actor']);
    final from = str(e['fromStatus']), to = str(e['toStatus']);
    return _Row(
      icon: d.icon,
      tone: d.tone,
      title: d.title,
      last: last,
      photo: e['photoUrl'],
      lines: [
        if (d.detail.isNotEmpty) d.detail,
        if (from.isNotEmpty && to.isNotEmpty && from != to) '${statusLabel(from)} → ${statusLabel(to)}',
        if (str(e['receiverName']).isNotEmpty) '${to == 'collected' ? 'Collected' : 'Received'} by ${e['receiverName']}',
        if (str(asMap(e['partner'])['name']).isNotEmpty) 'Delivery partner: ${asMap(e['partner'])['name']}',
        if (str(e['reason']).isNotEmpty) 'Reason: ${e['reason']}',
        if (e['itemCount'] != null) '${plural(toInt(e['itemCount']), 'piece')} counted',
        if (!d.hideNote && str(e['note']).isNotEmpty) '“${e['note']}”',
      ],
      when: '${actor.isEmpty ? 'System' : '${str(actor['name']).isEmpty ? 'Someone' : actor['name']} (${roleLabel(str(actor['role']))})'} · ${formatDateTime(e['createdAt'])}',
    );
  }
}

({IconData icon, Tone tone, String title, String detail, bool hideNote}) describeEvent(Map<String, dynamic> e) {
  final note = str(e['note']);
  final amount = rupees(e['amount'], exact: true);
  ({IconData icon, Tone tone, String title, String detail, bool hideNote}) r(IconData i, Tone t, String title, {String detail = '', bool hide = false}) =>
      (icon: i, tone: t, title: title, detail: detail, hideNote: hide);
  switch (e['type']) {
    case 'driver_assigned':
      return r(Icons.person_add_alt_1_rounded, Tone.blue, note.isEmpty ? 'Delivery partner assigned' : note, hide: true);
    case 'pickup_started':
      return asMap(e['details'])['undo'] == true ? r(Icons.undo_rounded, Tone.amber, 'Out for pickup undone') : r(Icons.two_wheeler_rounded, Tone.violet, 'Out for pickup');
    case 'pickup_failed':
      return r(Icons.error_outline_rounded, Tone.red, 'Pickup attempt failed');
    case 'delivery_failed':
      return r(Icons.error_outline_rounded, Tone.red, 'Delivery attempt failed');
    case 'cash_collected':
      return r(Icons.payments_rounded, Tone.green, 'Cash received $amount');
    case 'correction':
      return r(Icons.edit_rounded, Tone.amber, 'Status corrected');
    case 'billed':
      return note.startsWith('Priced ')
          ? r(Icons.calculate_rounded, Tone.sky, 'Garments priced $amount', detail: note, hide: true)
          : r(Icons.calculate_rounded, Tone.sky, 'Bulk pickup billed $amount');
    case 'rescheduled':
      return r(Icons.edit_calendar_rounded, Tone.sky, 'Dates changed', detail: rescheduleText(asMap(e['details'])));
    case 'invoice':
      final cancelled = note.toLowerCase().contains('cancelled');
      return r(Icons.receipt_long_rounded, cancelled ? Tone.red : Tone.violet,
          '${note.isEmpty ? 'Invoice updated' : note}${!cancelled && e['amount'] != null ? ' · $amount' : ''}', hide: true);
    case 'payment':
      return r(Icons.credit_card_rounded, Tone.green, 'Payment received $amount', detail: note, hide: true);
    case 'payment_failed':
      return r(Icons.error_outline_rounded, Tone.red, 'Online payment failed', detail: note, hide: true);
    case 'pricing_reopened':
      return r(Icons.lock_open_rounded, Tone.amber, 'Pricing reopened');
    case 'received':
      return r(Icons.fact_check_rounded, Tone.sky, 'Bag counted at the store');
    case 'discrepancy_approved':
      return r(Icons.check_circle_outline_rounded, Tone.green, 'Count difference approved');
    case 'pickup_items':
      final lines = asList(asMap(e['details'])['lines']).where((l) => toInt(l['pickup']) > 0).map((l) => '${toInt(l['pickup'])} × ${l['name']}').join(', ');
      return r(Icons.inventory_2_rounded, Tone.blue, 'Pieces recorded at pickup', detail: lines);
  }
  final from = str(e['fromStatus']), to = str(e['toStatus']);
  if (to.isEmpty) return r(Icons.swap_horiz_rounded, Tone.slate, note.isEmpty ? humanize(e['type'] ?? 'update') : note, hide: note.isNotEmpty);
  if (to == 'delivered') return r(Icons.local_shipping_rounded, Tone.green, 'Delivered');
  if (to == 'collected') return r(Icons.storefront_rounded, Tone.green, 'Collected at the shop');
  if (to == 'cancelled') return r(Icons.block_rounded, Tone.red, 'Cancelled');
  if (to == 'ready' && const ['out_for_delivery', 'ready_for_pickup'].contains(from)) return r(Icons.undo_rounded, Tone.amber, 'Back to Ready');
  const driver = {'picked_up': 'Picked up from the customer', 'in_process': 'Handed to the store', 'out_for_delivery': 'Out for delivery'};
  final byDriver = asMap(e['actor'])['role'] == 'driver';
  return r(to.startsWith('ready') ? Icons.check_circle_outline_rounded : Icons.swap_horiz_rounded, to.startsWith('ready') ? Tone.green : Tone.slate,
      byDriver ? driver[to] ?? statusLabel(to) : 'Marked ${statusLabel(to)}');
}

/// "Pickup Tue 22 Dec, 10 AM → Wed 23 Dec, 2 PM · Due not set → Fri 25 Dec": only what changed
String rescheduleText(Map<String, dynamic> details) {
  final from = asMap(details['from']), to = asMap(details['to']);
  String slot(Map<String, dynamic> x) {
    for (final v in [x['timeSlotLabel'], asMap(x['timeSlot'])['label'], x['timeSlot'] is String ? x['timeSlot'] : null]) {
      if (str(v).isNotEmpty) return str(v);
    }
    return timeLabel(x['startTime']);
  }

  String day(Object? v) => validDay(v).isEmpty ? '' : dayWord(validDay(v));
  String join(List<String> p) => p.where((s) => s.isNotEmpty).join(', ');
  final pairs = [
    ('Pickup', 'Pickup slot', join([day(from['pickupDate']), slot(from)]), join([day(to['pickupDate']), slot(to)]), const ['pickupDate']),
    ('Due', 'Due time', join([day(from['dueDate'] ?? from['estimatedDeliveryDate']), timeLabel(from['dueTime'])]),
        join([day(to['dueDate'] ?? to['estimatedDeliveryDate']), timeLabel(to['dueTime'])]), const ['dueDate', 'estimatedDeliveryDate']),
  ];
  return [
    for (final (name, timeName, a, b, keys) in pairs)
      if (a != b) '${keys.any((k) => from.containsKey(k) || to.containsKey(k)) ? name : timeName} ${a.isEmpty ? 'not set' : a} → ${b.isEmpty ? 'not set' : b}',
  ].join(' · ');
}

class _Row extends StatelessWidget {
  const _Row({required this.icon, required this.tone, required this.title, required this.lines, required this.when, required this.last, this.photo});
  final IconData icon;
  final Tone tone;
  final String title;
  final List<String> lines;
  final String when;
  final bool last;
  final Object? photo;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Column(children: [
            IconTile(icon, tone: tone, size: 34),
            if (!last) Expanded(child: Container(width: 2, margin: const EdgeInsets.symmetric(vertical: 4), color: AppColors.border)),
          ]),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 18, top: 4),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                for (final l in lines) Text(l, style: context.text.bodySmall?.copyWith(color: AppColors.slate, height: 1.5)),
                if (mediaUrl(photo) != null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: InkWell(onTap: () => openLink(context, mediaUrl(photo)!), child: NetImage(photo, size: 72)),
                  ),
                const SizedBox(height: 2),
                Text(when, style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11.5)),
              ]),
            ),
          ),
        ]),
      );
}
