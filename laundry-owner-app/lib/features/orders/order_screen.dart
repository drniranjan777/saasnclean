import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/garment_picture.dart';
import '../shared/weight.dart';
import 'order_data.dart';
import 'order_logic.dart';
import 'order_steps.dart';
import 'tell_customer.dart';

/// One order: where it is, everything that can be done with it, and its details. The main next step stays at the
/// bottom, under the thumb.
class OrderScreen extends ConsumerWidget {
  const OrderScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = ref.watch(orderProvider(id));
    final o = value.value;
    final role = ref.watch(roleProvider);
    final main = o == null ? null : mainAction(o, role);
    final busy = ref.watch(busyOrdersProvider.select((b) => b.contains(id)));
    return Scaffold(
      appBar: AppBar(
        title: Text(o == null ? 'Order' : 'Order #${o['orderNumber']}'),
        actions: [
          if (o != null)
            IconButton(
              tooltip: 'Copy the order number',
              onPressed: () {
                Clipboard.setData(ClipboardData(text: str(o['orderNumber'])));
                toast(context, 'Order number copied');
              },
              icon: const Icon(Icons.copy_rounded, size: 20),
            ),
        ],
      ),
      body: AsyncBody(
        value: value,
        skeleton: const SkeletonList(height: 130),
        onRefresh: () async {
          try {
            final _ = await ref.refresh(orderProvider(id).future);
          } catch (_) {/* shown by the page */}
        },
        data: (o) => _Body(o),
      ),
      bottomNavigationBar: main == null
          ? null
          : Container(
              decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x14062C5A), blurRadius: 16, offset: Offset(0, -4))]),
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: SafeArea(
                top: false,
                child: Align(
                  heightFactor: 1,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 728),
                    child: SizedBox(
                      width: double.infinity,
                      child: BusyButton(label: main.label, icon: main.icon, accent: isNew(o!), busy: busy, onPressed: () => runOrderAction(context, ref, o, main)),
                    ),
                  ),
                ),
              ),
            ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body(this.o);
  final Order o;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final actions = otherActions(o, role);
    final main = mainAction(o, role);
    final contacts = actions.where((a) => a.act == Act.call || a.act == Act.whatsapp).toList();
    final steps = actions.where((a) => !contacts.contains(a) && !a.danger).toList();
    final danger = actions.where((a) => a.danger).toList();
    final store = storeOf(ref, o);
    final t = context.text;
    final status = statusPill(o), pay = paymentPill(o);
    final date = dateLine(o);
    final prices = priceSummary(o);
    final place = isOffline(o) ? '' : placeOf(o);
    final driver = asMap(o['driver']);
    final items = asList(o['items']);
    final failure = asMap(o['lastFailure']);
    void run(OrderAction a) => runOrderAction(context, ref, o, a);

    String dayTime(Object? day, String time) => validDay(day).isEmpty ? '—' : '${dayWord(validDay(day))}${time.isEmpty ? '' : ', $time'}';
    final slot = asMap(o['timeSlot']);
    final method = str(o['paymentMethodDetail']).isNotEmpty
        ? str(o['paymentMethodDetail'])
        : const {'cod': 'Cash', 'upi': 'UPI', 'card': 'Card', 'wallet': 'Wallet'}[o['paymentMethod']] ?? humanize(o['paymentMethod']);

    return PageList(children: [
      // Where it is
      AppCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Wrap(spacing: 6, runSpacing: 6, children: [
              Pill(status.label, tone: status.tone, dot: true),
              Pill(isOffline(o) ? 'Store order' : 'App order', icon: isOffline(o) ? Icons.storefront_rounded : Icons.phone_iphone_rounded),
              if (o['bookingType'] == 'bulk_pickup') const Pill('Bulk pickup', tone: Tone.violet),
          ]),
          const SizedBox(height: 12),
          Wrap(spacing: 10, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            if (!isUnbilled(o)) Text(rupees(o['total']), style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            Pill(pay.label, tone: pay.tone, icon: pay.icon),
          ]),
          if (progressOf(o) case final p?) ...[const SizedBox(height: 18), _Tracker(p.steps, p.at)],
          if (date != null) ...[
            const SizedBox(height: 14),
            Row(children: [
              Icon(date.icon, size: 19, color: date.overdue ? AppColors.red : AppColors.blue),
              const SizedBox(width: 8),
              Expanded(child: Text('${date.text}${date.overdue ? ' · late' : ''}', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: date.overdue ? AppColors.red : null))),
              if (steps.where((a) => a.act == Act.schedule).firstOrNull case final a?)
                IconButton(tooltip: 'Edit dates', visualDensity: VisualDensity.compact, onPressed: () => run(a), icon: const Icon(Icons.edit_calendar_rounded, size: 20, color: AppColors.blue)),
            ]),
          ],
        ]),
      ),
      if (o['status'] == 'pending' && !isOffline(o)) const Banner2("Online payment isn't complete: check with the customer how they'll pay."),
      if (o['verificationStatus'] == 'discrepancy' && !finished.contains(o['status']))
        const Banner2('The pieces counted at the store differ from the pickup.', icon: Icons.rule_rounded),
      if (toInt(o['failedAttempts']) > 0 && !finished.contains(o['status']))
        Banner2('${plural(toInt(o['failedAttempts']), 'failed attempt')}${str(failure['reason']).isEmpty ? '' : ': ${failure['reason']}'}', tone: Tone.red, icon: Icons.error_outline_rounded),

      // Who
      AppCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Avatar(str(o['customerName']), size: 46),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(customerOf(o), style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 15.5)),
                if (str(o['customerPhone']).isNotEmpty) Text(formatPhone(o['customerPhone']), style: t.bodyMedium?.copyWith(color: AppColors.muted)),
              ]),
            ),
            for (final a in contacts)
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: IconButton.filledTonal(
                  tooltip: a.label,
                  style: IconButton.styleFrom(backgroundColor: a.act == Act.call ? AppColors.blueTint : AppColors.greenTint, foregroundColor: a.act == Act.call ? AppColors.blue : AppColors.green, minimumSize: const Size(46, 46)),
                  onPressed: () => run(a),
                  icon: a.act == Act.whatsapp ? const WhatsAppIcon(size: 23) : Icon(a.icon, size: 21),
                ),
              ),
          ]),
          if (place.isNotEmpty) ...[
            const Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Divider()),
            InkWell(
              onTap: () => openLink(context, 'https://www.google.com/maps/search/?api=1&query=${Uri.encodeQueryComponent(place)}'),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(children: [
                  const Icon(Icons.location_on_outlined, size: 20, color: AppColors.accentDeep),
                  const SizedBox(width: 8),
                  Expanded(child: Text(place, style: t.bodyMedium?.copyWith(height: 1.4))),
                  const SizedBox(width: 8),
                  Text('Map', style: t.labelLarge?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w800)),
                ]),
              ),
            ),
          ],
          if ((str(o['customerNote']).isNotEmpty ? str(o['customerNote']) : str(o['notes'])) case final note when note.isNotEmpty) ...[
            const SizedBox(height: 10),
            Banner2(note, icon: Icons.sticky_note_2_outlined),
          ],
        ]),
      ),

      // What can be done
      if (steps.isNotEmpty)
        TileGrid(minWidth: 145, gap: 10, children: [
          for (final a in steps)
            AppCard(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
              onTap: () => run(a),
              child: Row(children: [
                Icon(a.icon, size: 20, color: AppColors.blue),
                const SizedBox(width: 9),
                Expanded(child: Text(a.label, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(fontWeight: FontWeight.w700, fontSize: 12.5, height: 1.25))),
              ]),
            ),
        ]),

      // What
      SectionCard(
        title: 'Items',
        icon: Icons.checkroom_rounded,
        trailing: items.isEmpty ? null : Pill(plural(pieceCount(o), 'piece')),
        children: [
          if (items.isEmpty)
            Text(o['bookingType'] == 'bulk_pickup' ? 'The clothes are counted and billed after pickup.' : 'No items yet.', style: t.bodyMedium?.copyWith(color: AppColors.muted)),
          for (final i in items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(children: [
                GarmentPicture(name: str(i['name']), size: 40),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(toNum(i['kg']) > 0 ? '${kgText(i['kg'])} ${i['name']}${piecesText(i['pieces'])}' : '${linePieces(i)} × ${i['name']}', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                    if ([i['serviceName'], i['garmentColor'] ?? i['color'], i['size']].map(str).where((s) => s.isNotEmpty).join(' · ') case final d when d.isNotEmpty)
                      Text(d, style: t.bodySmall?.copyWith(color: AppColors.muted)),
                    if (str(i['itemNote']).isNotEmpty) Text(str(i['itemNote']), style: t.bodySmall?.copyWith(color: AppColors.accentDeep, fontWeight: FontWeight.w600)),
                  ]),
                ),
                const SizedBox(width: 10),
                Text(rupees(i['lineTotal']), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              ]),
            ),
          if (!isUnbilled(o)) ...[
            const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider()),
            for (final (k, v) in prices.lines) KeyValue(k, v),
            KeyValue('Total', rupees(o['total'], exact: true), bold: true),
            if (prices.note.isNotEmpty) Text(prices.note, textAlign: TextAlign.right, style: t.bodySmall?.copyWith(color: AppColors.muted)),
            if (balanceDue(o) > 0 && toNum(o['amountPaid']) > 0 && o['paymentStatus'] != 'paid') KeyValue('Received', rupees(o['amountPaid'], exact: true), color: AppColors.green),
            if (balanceDue(o) > 0 && o['paymentStatus'] != 'paid') KeyValue('Still to pay', rupees(balanceDue(o), exact: true), color: AppColors.red),
          ],
        ],
      ),

      SectionCard(title: 'Details', icon: Icons.info_outline_rounded, children: [
        KeyValue('Ordered', formatDateTime(o['createdAt'] ?? o['created_at'])),
        if (!isOffline(o)) KeyValue('Pickup', dayTime(o['pickupDate'], timeLabel(slot['startTime']).isEmpty ? str(slot['label']) : '${timeLabel(slot['startTime'])}${timeLabel(slot['endTime']).isEmpty ? '' : ' – ${timeLabel(slot['endTime'])}'}')),
        KeyValue('Due', dayTime(o['estimatedDeliveryDate'], timeLabel(o['dueTime']))),
        KeyValue('Store', store.isEmpty ? 'Not assigned' : store),
        KeyValue('Payment', method.isEmpty ? '—' : method),
        KeyValue('Invoice', str(asMap(o['invoice'])['invoiceNumber'] ?? o['invoiceNumber']).isEmpty ? '—' : str(asMap(o['invoice'])['invoiceNumber'] ?? o['invoiceNumber'])),
        if (driver.isNotEmpty) KeyValue('Delivery partner', '${driver['name']}${str(driver['phone']).isEmpty ? '' : '\n${formatPhone(driver['phone'])}'}'),
        if (o['deliveredAt'] != null) KeyValue('Delivered', '${formatDateTime(o['deliveredAt'])}${str(o['receivedBy']).isEmpty ? '' : '\nto ${o['receivedBy']}'}'),
        if (o['collectedAt'] != null) KeyValue('Collected', '${formatDateTime(o['collectedAt'])}${str(o['collectedBy']).isEmpty ? '' : '\nby ${o['collectedBy']}'}'),
      ]),

      // Owners can hand an app order to another store; store bills stay where they were billed
      if (role == 'admin' && !isOffline(o) && !finished.contains(o['status']) && (ref.watch(storesProvider).value ?? const []).where((l) => l['isActive'] == true && l['id'] != o['locationId']).isNotEmpty)
        OutlinedButton.icon(onPressed: () => _moveStore(context, ref), icon: const Icon(Icons.store_mall_directory_outlined), label: Text(o['locationId'] == null ? 'Give to a store' : 'Move to another store')),
      for (final a in danger)
        TextButton.icon(style: TextButton.styleFrom(foregroundColor: AppColors.red, minimumSize: const Size(0, 48)), onPressed: () => run(a), icon: Icon(a.icon, size: 19), label: Text(a.label)),
      if (main == null && can(role, Cap.ordersView)) const SizedBox(height: 8),
    ]);
  }

  Future<void> _moveStore(BuildContext context, WidgetRef ref) async {
    final stores = (ref.read(storesProvider).value ?? const []).where((l) => l['isActive'] == true && l['id'] != o['locationId']).toList();
    String? to = stores.length == 1 ? str(stores.first['id']) : null;
    final ok = await showFormSheet(
      context,
      title: 'Move to another store',
      subtitle: 'Order #${o['orderNumber']}',
      action: 'Move order',
      problem: () => to == null ? 'Choose a store.' : null,
      fields: (c, set) => [
        AppDropdown<String>(label: 'Store', value: to, options: {for (final l in stores) str(l['id']): str(l['name'])}, onChanged: (v) => set(() => to = v)),
        if (str(o['driverId']).isNotEmpty) const Banner2('A delivery partner who works only at the old store is taken off the order.'),
      ],
      onSave: () async {
        final r = await ref.read(apiProvider).patch('/admin/bookings/${o['id']}/location', {'locationId': to});
        return r.message.isEmpty ? 'Order moved' : r.message;
      },
    );
    if (ok && context.mounted) ordersChanged(ref);
  }
}

/// Milestones joined by a line; done ones are filled
class _Tracker extends StatelessWidget {
  const _Tracker(this.steps, this.at);
  final List<(String, IconData)> steps;
  final int at;

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Step ${at + 1} of ${steps.length}: ${steps[at].$1}',
        excludeSemantics: true,
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final (i, s) in steps.indexed)
            Expanded(
              child: Column(children: [
                Row(children: [
                  Expanded(child: Container(height: 3, color: i == 0 ? Colors.transparent : (i <= at ? AppColors.blue : AppColors.border))),
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: i < at ? AppColors.blue : (i == at ? AppColors.accent : AppColors.bg),
                      border: i > at ? Border.all(color: AppColors.border, width: 1.5) : null,
                    ),
                    child: Icon(i < at ? Icons.check_rounded : s.$2, size: 18, color: i <= at ? Colors.white : AppColors.faint),
                  ),
                  Expanded(child: Container(height: 3, color: i == steps.length - 1 ? Colors.transparent : (i < at ? AppColors.blue : AppColors.border))),
                ]),
                const SizedBox(height: 6),
                Text(s.$1,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    style: context.text.labelSmall?.copyWith(fontSize: 10.5, fontWeight: i == at ? FontWeight.w800 : FontWeight.w600, color: i == at ? AppColors.accentDeep : (i < at ? AppColors.navy : AppColors.muted))),
              ]),
            ),
        ]),
      );
}
