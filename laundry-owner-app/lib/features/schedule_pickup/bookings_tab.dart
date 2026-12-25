import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../partners/partners_screen.dart';
import '../shared/bill_sheet.dart';
import '../shared/date_range.dart';
import '../shared/paged.dart';
import '../shared/status.dart';
import '../orders/tell_customer.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

const _payments = {'': 'Any payment', 'pending': 'Not paid', 'paid': 'Paid', 'failed': 'Failed', 'refunded': 'Refunded'};

/// Bulk pickups by pickup date, with the filters needed to plan the day.
class BookingsTab extends ConsumerStatefulWidget {
  const BookingsTab({super.key});

  @override
  ConsumerState<BookingsTab> createState() => _BookingsTabState();
}

class _BookingsTabState extends ConsumerState<BookingsTab> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  static DayRange get _soon => comingPresets(istToday()).values.first;
  String _q = '';
  DayRange _days = _soon;
  final _f = {'status': '', 'timeSlotId': '', 'driverId': '', 'paymentStatus': '', 'locationId': ''};

  void _set(String key, String? v) => setState(() => _f[key] = v ?? '');

  Future<void> _filters() async {
    final all = ref.read(storeScopeProvider) == null;
    final stores = storeNames(ref);
    List<Map<String, dynamic>> slots = const [], partners = const [];
    try {
      slots = (await ref.read(pickupSlotsProvider.future)).list;
      partners = (await ref.read(partnersProvider.future)).where((p) => p['isActive'] == true).toList();
    } catch (_) {/* the other filters still work */}
    if (!mounted) return;
    await showAppSheet<void>(
      context,
      title: 'Filter pickups',
      builder: (c, set) {
        Widget pick(String label, String key, Map<String, String> options) =>
            AppDropdown<String>(label: label, value: _f[key], options: options, onChanged: (v) => set(() => _set(key, v)));
        return [
          Labeled('Pickup date', DayRangeFields(value: _days, presets: comingPresets, onChanged: (v) => set(() => setState(() => _days = v)))),
          pick('Status', 'status', {'': 'Any status', for (final s in orderStatuses) s: humanize(s)}),
          pick('Time slot', 'timeSlotId', {'': 'All slots', for (final s in slots) str(s['id']): '${s['label']}${s['isActive'] == true ? '' : ' (off)'}'}),
          pick('Partner', 'driverId', {'': 'All partners', 'none': 'Not assigned', for (final p in partners) str(p['id']): str(p['name'])}),
          pick('Payment', 'paymentStatus', _payments),
          if (all && stores.length > 1) pick('Store', 'locationId', {'': 'All stores', ...stores}),
        ];
      },
      footer: (c, set) => Row(children: [
        Expanded(child: OutlinedButton(onPressed: () => set(_reset), child: const Text('Reset'))),
        const SizedBox(width: 12),
        Expanded(child: FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Show'))),
      ]),
    );
  }

  void _reset() => setState(() {
        _days = _soon;
        _f.updateAll((_, _) => '');
      });

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final query = pageQuery('/bookings', 'bookings',
        {'bookingType': 'bulk_pickup', 'sort': 'pickup', 'limit': 25, 'search': _q, 'pickupFrom': _days.from, 'pickupTo': _days.to, ..._f});
    final on = _days != _soon || _f.values.any((v) => v.isNotEmpty);
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 8, 2),
        child: Row(children: [
          Expanded(child: SearchBox(hint: 'Order, customer or mobile', onChanged: (q) => setState(() => _q = q))),
          FilterButton(on: on, onPressed: _filters),
        ]),
      ),
      Expanded(
        child: AsyncBody(
          value: ref.watch(pagedProvider(query)),
          onRefresh: () {
            ref.invalidate(pickupSummaryProvider);
            return ref.refresh(pagedProvider(query).future);
          },
          data: (p) => PageList(children: [
            if (_q.isEmpty)
              _Summary(onWaiting: () => setState(() {
                    _reset();
                    _days = anyDay;
                    _f['driverId'] = 'none';
                  })),
            Row(children: [
              Expanded(
                child: Text('${plural(p.total, 'bulk pickup')} · ${rangeLabel(_days, presets: comingPresets)}',
                    style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.slate)),
              ),
              if (on) TextButton(onPressed: _reset, child: const Text('Reset filters')),
            ]),
            if (p.rows.isEmpty) EmptyState(icon: Icons.local_shipping_outlined, title: 'No bulk pickups here', message: on || _q.isNotEmpty ? 'Nothing matches these filters.' : 'Pickups booked in the customer app for the next two weeks appear here.'),
            for (final b in p.rows) _BookingCard(b),
            ShowMore(query),
          ]),
        ),
      ),
    ]);
  }
}

class _Summary extends ConsumerWidget {
  const _Summary({required this.onWaiting});
  final VoidCallback onWaiting;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(pickupSummaryProvider).value?.map;
    if (s == null) return const SizedBox.shrink();
    final by = asMap(s['byStatus']);
    int n(String a, String b) => toInt(by[a]) + toInt(by[b]);
    final until = addDays(str(s['today']), 7);
    final next7 = asList(s['upcoming']).where((u) => u['bookingType'] == 'bulk_pickup' && str(u['date']).compareTo(until) <= 0).fold(0, (sum, u) => sum + toInt(u['count']));
    final taking = s['enabled'] == true && s['bulkEnabled'] == true;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Align(
        alignment: Alignment.centerLeft,
        child: Pill(taking ? 'Taking bookings' : 'Bookings paused', tone: taking ? Tone.green : Tone.red, dot: true),
      ),
      const SizedBox(height: 10),
      TileGrid(minWidth: 140, children: [
        StatTile(label: 'Need a partner', value: count(s['unassigned']), icon: Icons.person_search_rounded, tone: Tone.orange, onTap: onWaiting),
        StatTile(label: 'Next 7 days', value: count(next7), icon: Icons.event_available_rounded),
        StatTile(label: 'To bill / processing', value: count(n('picked_up', 'in_process')), icon: Icons.calculate_outlined, tone: Tone.sky),
        StatTile(label: 'Delivered', value: count(n('delivered', 'collected')), icon: Icons.check_circle_outline_rounded, tone: Tone.green),
      ]),
    ]);
  }
}

class _BookingCard extends ConsumerWidget {
  const _BookingCard(this.b);
  final Map<String, dynamic> b;

  /// Give the pickup to a partner of its store; an order not accepted yet is accepted by this.
  Future<void> _assign(BuildContext context, WidgetRef ref) async {
    final List<Map<String, dynamic>> partners;
    try {
      partners = await ref.read(partnersProvider.future);
    } catch (e) {
      if (context.mounted) toastError(context, e);
      return;
    }
    if (!context.mounted) return;
    final store = b['locationId'];
    final choices = [for (final p in partners) if (p['isActive'] == true && (store == null || p['locationId'] == null || p['locationId'] == store)) p];
    final id = await showAppSheet<String>(
      context,
      title: 'Pickup partner',
      subtitle: 'Order #${b['orderNumber']}',
      builder: (c, _) => [
        if (choices.isEmpty) const EmptyState(icon: Icons.two_wheeler_rounded, title: 'No partner at this store', message: 'Add an active one under Delivery partners.'),
        for (final p in choices)
          AppCard(
            onTap: p['id'] == b['driverId'] ? null : () => Navigator.pop(c, str(p['id'])),
            child: Row(children: [
              Avatar(str(p['name']), size: 38),
              const SizedBox(width: 12),
              Expanded(child: Text(str(p['name']), style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
              const SizedBox(width: 8),
              p['id'] == b['driverId'] ? const Pill('Now', tone: Tone.green) : Pill('${count(p['activeOrders'])} active'),
            ]),
          ),
      ],
    );
    if (id == null || !context.mounted) return;
    final tell = TellCustomer(context, ref, b);
    try {
      // expectedDriverId: refused when someone else changed the partner meanwhile
      await ref.read(apiProvider).post('/admin/bookings/${b['id']}/assign-driver', {'driverId': id, 'expectedDriverId': b['driverId']});
      if (context.mounted) toast(context, 'Pickup partner assigned');
      await tell.ifMoved(said: 'Pickup partner assigned');
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
    if (context.mounted) {
      refreshPickup(ref);
      ref.invalidate(partnersProvider);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (payment, tone) = paymentPill(b);
    final billed = toPaise(b['total']) > 0;
    final partner = str(asMap(b['driver'])['name']);
    final day = validDay(b['pickupDate']);
    final slot = asMap(b['timeSlot']);
    final phone = formatPhone(b['customerPhone']);
    final slim = OutlinedButton.styleFrom(minimumSize: const Size(0, 44), padding: const EdgeInsets.symmetric(horizontal: 10));
    return AppCard(
      onTap: () => context.push(Routes.order(str(b['id']))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(day.isEmpty ? 'No date' : dayWord(day), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text(slot.isEmpty ? 'No time slot' : timeRange(slot['startTime'], slot['endTime']), style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
            ]),
          ),
          const SizedBox(width: 8),
          Flexible(child: Align(alignment: Alignment.centerRight, heightFactor: 1, child: StatusPill(b['status']))),
        ]),
        const Divider(height: 20),
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(b['customerName']).isEmpty ? 'Customer' : str(b['customerName']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(['#${b['orderNumber']}', if (phone.isNotEmpty) phone].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              if (ref.watch(storeScopeProvider) == null) IconLine(Icons.storefront_outlined, storeNames(ref)[b['locationId']] ?? 'No store'),
              IconLine(Icons.two_wheeler_rounded, partner.isEmpty ? 'No partner yet' : partner, color: partner.isEmpty && canAssign(b) ? AppColors.accentDeep : AppColors.muted),
              if (str(b['notes']).isNotEmpty) IconLine(Icons.sticky_note_2_outlined, str(b['notes']), lines: 2),
            ]),
          ),
          if (mobileDigits(b['customerPhone']).isNotEmpty)
            IconButton.filledTonal(tooltip: 'Call the customer', onPressed: () => callPhone(context, b['customerPhone']), icon: const Icon(Icons.call_rounded, size: 20)),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: Text(billed ? rupees(b['total']) : 'Not billed', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy))),
          Flexible(flex: 2, child: Align(alignment: Alignment.centerRight, heightFactor: 1, child: Pill(payment, tone: tone))),
        ]),
        if (canAssign(b) || canBill(b)) ...[
          const SizedBox(height: 10),
          Row(children: [
            if (canAssign(b))
              Expanded(
                child: OutlinedButton.icon(
                    style: slim, onPressed: () => _assign(context, ref), icon: const Icon(Icons.two_wheeler_rounded, size: 18), label: Text(b['driverId'] == null ? 'Assign partner' : 'Change partner')),
              ),
            if (canBill(b))
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                  onPressed: () async {
                    if (await billPickup(context, b) && context.mounted) refreshPickup(ref);
                  },
                  icon: const Icon(Icons.calculate_outlined, size: 18),
                  label: Text(billed ? 'Edit bill' : 'Bill'),
                ),
              ),
          ]),
        ],
      ]),
    );
  }
}
