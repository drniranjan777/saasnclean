import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/bill_sheet.dart';
import 'collect_sheet.dart';
import 'history_sheet.dart';
import 'order_data.dart';
import 'order_logic.dart';
import 'tell_customer.dart';

/// Orders whose status is being saved: their buttons wait
class BusyOrders extends Notifier<Set<String>> {
  @override
  Set<String> build() => const {};
  bool start(String id) {
    if (state.contains(id)) return false;
    state = {...state, id};
    return true;
  }

  void stop(String id) => state = {...state}..remove(id);
}

final busyOrdersProvider = NotifierProvider<BusyOrders, Set<String>>(BusyOrders.new);

/// Carry out a step chosen for an order: a status change, or the sheet that step needs. Shared by the board, history
/// and the order page.
Future<void> runOrderAction(BuildContext context, WidgetRef ref, Order o, OrderAction a) async {
  final id = str(o['id']);
  final tell = TellCustomer(context, ref, o);
  var told = false; // nothing to tell the customer, or the page itself offered it
  switch (a.act) {
    case Act.call:
      return callPhone(context, o['customerPhone']);
    case Act.whatsapp:
      final api = ref.read(apiProvider);
      if (await openLink(context, whatsappLink(o, storeNow(ref, o)))) countWhatsApp(api);
      return;
    case Act.garments:
      await context.push(Routes.garments(id));
    case Act.receive:
      await context.push(Routes.receivingSheet(id));
      told = true;
    case Act.history:
      return showOrderHistory(context, id, str(o['orderNumber']));
    case Act.move:
      await _moveTo(context, ref, o, a.to!);
      return;
    case Act.startPickup:
      await _save(context, ref, o, 'Out for pickup', {'pickupStartedAt': DateTime.now().toIso8601String()}, (api) => api.post('/admin/bookings/$id/start-pickup'));
      return;
    case Act.assign:
      if (await showSheetWidget<bool>(context, _AssignSheet(order: o)) != true) return;
    case Act.bill:
      if (!await billPickup(context, o)) return;
      told = true;
    case Act.collectCounter:
      await showSheetWidget<bool>(context, CollectSheet(order: o)); // a step may be saved even when it was closed early
    case Act.deliver:
      if (!await _deliver(context, ref, o)) return;
    case Act.schedule:
      if (await showSheetWidget<bool>(context, _ScheduleSheet(order: o)) != true) return;
      told = true;
    case Act.cancel || Act.backToReady:
      if (!await _withReason(context, ref, o, a.to!)) return;
      told = true;
    case Act.correct:
      if (!await _correct(context, ref, o)) return;
      told = true;
  }
  if (context.mounted) ordersChanged(ref);
  if (!told) await tell.ifMoved();
}

Future<void> _moveTo(BuildContext context, WidgetRef ref, Order o, String to) =>
    _save(context, ref, o, moveLabel(to), {'status': to, 'pickupStartedAt': null}, (api) => api.patch('/bookings/${o['id']}/status', {'status': to}));

/// A step without a sheet: saved at once, with the order's buttons waiting. [after]: what it changes on the order, for the
/// message to the customer
Future<void> _save(BuildContext context, WidgetRef ref, Order o, String done, Order after, Future<Object?> Function(Api api) send) async {
  final id = str(o['id']);
  final busy = ref.read(busyOrdersProvider.notifier);
  final tell = TellCustomer(context, ref, o);
  if (!busy.start(id)) return;
  HapticFeedback.selectionClick();
  try {
    await send(ref.read(apiProvider));
    final said = '#${o['orderNumber']} → $done';
    if (!tell.offer({...o, ...after}, said: said) && context.mounted) toast(context, said);
  } catch (e) {
    if (context.mounted) toastError(context, e);
  } finally {
    busy.stop(id);
    if (context.mounted) ordersChanged(ref);
  }
}

/// Order number, customer and money at the top of a step's sheet
class OrderSummaryBox extends StatelessWidget {
  const OrderSummaryBox(this.o, {super.key});
  final Order o;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Avatar(str(o['customerName']), size: 38),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(customerOf(o), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(itemsText(o), maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          const SizedBox(width: 10),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(rupees(o['total']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            Pill(paymentPill(o).label, tone: paymentPill(o).tone),
          ]),
        ]),
      );
}

// ---- Pickup / delivery partner ----
class _AssignSheet extends ConsumerStatefulWidget {
  const _AssignSheet({required this.order});
  final Order order;

  @override
  ConsumerState<_AssignSheet> createState() => _AssignSheetState();
}

class _AssignSheetState extends ConsumerState<_AssignSheet> {
  late String _id = str(widget.order['driverId']);
  bool _busy = false;
  String? _error;

  Order get o => widget.order;
  bool get _accepts => const ['pending', 'confirmed'].contains(o['status']) && str(o['driverId']).isEmpty;
  bool get _pickup => !isOffline(o) && const ['pending', 'confirmed', 'pickup_scheduled'].contains(o['status']);

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // No one chosen: only accept it. expectedDriverId: the server refuses when someone else changed the partner meanwhile
      if (_id.isEmpty) {
        await ref.read(apiProvider).patch('/bookings/${o['id']}/status', {'status': 'pickup_scheduled'});
      } else {
        await ref.read(apiProvider).post('/admin/bookings/${o['id']}/assign-driver', {'driverId': _id, 'expectedDriverId': o['driverId']});
      }
      if (!mounted) return;
      toast(context, _accepts ? '#${o['orderNumber']} → Order accepted' : (_pickup ? 'Pickup boy assigned' : 'Delivery partner assigned'));
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      final m = ApiException.from(e).message;
      if (RegExp("someone else just changed|can't get a partner now", caseSensitive: false).hasMatch(m)) {
        toast(context, m, error: true);
        Navigator.pop(context, true); // show it as it is now
        return;
      }
      setState(() {
        _busy = false;
        _error = m;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final partners = ref.watch(activePartnersProvider);
    final at = o['locationId'];
    final list = (partners.value ?? const []).where((d) => at == null || d['locationId'] == null || d['locationId'] == at).toList();
    final chosen = list.any((d) => d['id'] == _id) ? _id : '';
    return SheetFrame(
      title: _accepts ? 'Accept order' : (_pickup ? 'Pickup boy' : 'Delivery partner'),
      subtitle: 'Order #${o['orderNumber']}',
      footer: BusyButton(label: _accepts ? 'Accept order' : 'Assign', busy: _busy, onPressed: (chosen.isEmpty && !_accepts) || (chosen.isNotEmpty && chosen == str(o['driverId'])) ? null : _save),
      children: [
        OrderSummaryBox(o),
        if (o['status'] == 'pending')
          const Banner2("Online payment isn't complete for this order: check with the customer how they'll pay."),
        if (partners.isLoading && !partners.hasValue)
          const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator()))
        else if (partners.hasError && !partners.hasValue)
          Banner2("Couldn't load the delivery partners.", tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(activePartnersProvider))
        else if (list.isEmpty)
          const Banner2("No active delivery partner works at this order's store. Add one under More → Delivery partners.")
        else ...[
          if (_accepts)
            _ChoiceTile(selected: chosen.isEmpty, onTap: () => setState(() => _id = ''), title: 'Choose later', subtitle: 'Only accept the order now'),
          for (final d in list)
            _ChoiceTile(
              selected: d['id'] == chosen,
              onTap: () => setState(() => _id = str(d['id'])),
              leading: Avatar(str(d['name']), size: 40),
              title: str(d['name']),
              subtitle: d['activeOrders'] == null ? formatPhone(d['phone']) : '${plural(toInt(d['activeOrders']), 'active order')} · ${formatPhone(d['phone'])}',
            ),
        ],
        if (_accepts && list.isNotEmpty)
          Text('The order moves to Pickup. A pickup boy chosen here sees it in his app.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        if (_error != null) Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded),
      ],
    );
  }
}

class _ChoiceTile extends StatelessWidget {
  const _ChoiceTile({required this.selected, required this.onTap, required this.title, this.subtitle, this.leading});
  final bool selected;
  final VoidCallback onTap;
  final String title;
  final String? subtitle;
  final Widget? leading;

  @override
  Widget build(BuildContext context) => Semantics(
        inMutuallyExclusiveGroup: true,
        checked: selected,
        child: AppCard(
          onTap: onTap,
          color: selected ? AppColors.blueTint : null,
          borderColor: selected ? AppColors.blue : null,
          padding: const EdgeInsets.all(11),
          child: Row(children: [
            if (leading != null) ...[leading!, const SizedBox(width: 11)],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                if (subtitle != null) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              ]),
            ),
            Icon(selected ? Icons.check_circle_rounded : Icons.circle_outlined, color: selected ? AppColors.blue : AppColors.faint),
          ]),
        ),
      );
}

// ---- Delivered ----
Future<bool> _deliver(BuildContext context, WidgetRef ref, Order o) {
  var receiver = str(o['receivedBy']).isNotEmpty ? str(o['receivedBy']) : str(o['customerName']).trim();
  var day = istToday(), time = istNowTime(), partner = str(o['driverId']), note = '';
  var cash = false, touched = false;
  final due = cashDue(o);
  return showFormSheet(
    context,
    title: 'Confirm delivered',
    subtitle: 'Order #${o['orderNumber']} · shown to the customer',
    action: 'Confirm delivered',
    problem: () => receiver.trim().length < 2 ? 'Enter who received the clothes.' : null,
    fields: (c, set) => [
      OrderSummaryBox(o),
      AppField(label: 'Received by', initial: receiver, maxLength: 100, helper: 'The customer, or who took the clothes (family, security).', onChanged: (v) => receiver = v),
      FieldRow([
        DateField(label: 'Delivered on', value: day, max: istToday(), onChanged: (v) => set(() => (day, touched) = (v, true))),
        TimeField(label: 'At', value: time, onChanged: (v) => set(() => (time, touched) = (v, true))),
      ]),
      Consumer(builder: (c, ref, _) {
        final at = o['locationId'];
        final list = (ref.watch(activePartnersProvider).value ?? const []).where((d) => at == null || d['locationId'] == null || d['locationId'] == at);
        return AppDropdown<String>(
          label: 'Delivery partner',
          value: list.any((d) => d['id'] == partner) ? partner : '',
          options: {'': str(o['driverId']).isEmpty ? 'None (delivered by staff)' : 'Assigned partner', for (final d in list) str(d['id']): str(d['name'])},
          onChanged: (v) => set(() => partner = v ?? ''),
        );
      }),
      AppField(label: 'Note (optional)', maxLines: 2, maxLength: 500, hint: 'e.g. Left with the security guard', onChanged: (v) => note = v),
      if (due > 0) SwitchRow(title: 'Cash received ${rupees(due)}', subtitle: 'Turn on when the customer paid now', value: cash, onChanged: (v) => set(() => cash = v)),
    ],
    onSave: () async {
      final at = touched ? DateTime.parse('${day}T$time:00$storeOffset') : DateTime.now();
      final r = await ref.read(apiProvider).post('/admin/bookings/${o['id']}/deliver', {
        'receiverName': receiver.trim(),
        'deliveredAt': at.toUtc().toIso8601String(),
        if (partner.isNotEmpty) 'partnerId': partner,
        if (note.trim().isNotEmpty) 'note': note.trim(),
        if (cash) 'cashCollected': due,
      });
      return r.message.isEmpty ? 'Delivered' : r.message;
    },
  );
}

// ---- Cancel, back to Ready ----
Future<bool> _withReason(BuildContext context, WidgetRef ref, Order o, String to) {
  final cancel = to == 'cancelled';
  final refund = cancel && o['orderType'] == 'online' && o['paymentStatus'] == 'paid' && const ['wallet', 'card', 'upi'].contains(o['paymentMethod']);
  var reason = '';
  return showFormSheet(
    context,
    title: cancel ? 'Cancel order #${o['orderNumber']}?' : (o['status'] == 'out_for_delivery' ? 'Delivery not done' : 'Deliver instead'),
    subtitle: cancel ? null : 'Order #${o['orderNumber']} goes back to Ready',
    action: cancel ? 'Cancel order' : 'Move back to Ready',
    danger: cancel,
    problem: () => reason.trim().length < 3 ? 'Write a short reason.' : null,
    fields: (c, set) => [
      OrderSummaryBox(o),
      if (refund) Banner2('The ${rupees(o['total'])} the customer paid goes back to their wallet.', tone: Tone.blue),
      AppField(
        label: 'Reason',
        maxLines: 3,
        maxLength: 255,
        autofocus: true,
        hint: cancel ? 'e.g. Customer called to cancel' : (o['status'] == 'out_for_delivery' ? 'e.g. Customer not at home' : 'e.g. Customer asked for home delivery'),
        onChanged: (v) => reason = v,
      ),
    ],
    onSave: () async {
      await ref.read(apiProvider).patch('/bookings/${o['id']}/status', {'status': to, 'reason': reason.trim()});
      return cancel ? 'Order cancelled' : 'Moved back to Ready';
    },
  );
}

// ---- Owner's correction ----
Future<bool> _correct(BuildContext context, WidgetRef ref, Order o) {
  final options = corrections[o['status']] ?? const <String>[];
  var to = options.first, reason = '';
  final closed = const ['delivered', 'collected'].contains(o['status']);
  return showFormSheet(
    context,
    title: 'Correct status',
    subtitle: 'For mistakes only. Recorded in the order history.',
    action: 'Correct status',
    problem: () => reason.trim().length < 5 ? 'Write a reason (at least 5 letters).' : null,
    fields: (c, set) => [
      Row(children: [
        Pill(statusLabel(o['status']), tone: statusPill(o).tone),
        const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Icon(Icons.arrow_forward_rounded, size: 18, color: AppColors.muted)),
        Pill(statusLabel(to), tone: Tone.blue),
      ]),
      if (options.length > 1)
        AppDropdown<String>(label: 'New status', value: to, options: {for (final s in options) s: statusLabel(s)}, onChanged: (v) => set(() => to = v ?? to)),
      if (closed) Banner2('The recorded ${o['status'] == 'delivered' ? 'delivery' : 'collection'} details are cleared. Payments are not changed.'),
      AppField(label: 'Reason', maxLines: 3, maxLength: 255, hint: 'e.g. Marked delivered on the wrong order', onChanged: (v) => reason = v),
    ],
    onSave: () async {
      final r = await ref.read(apiProvider).post('/admin/bookings/${o['id']}/correct-status', {'status': to, 'reason': reason.trim()});
      return r.message.isEmpty ? 'Status corrected' : r.message;
    },
  );
}

// ---- Dates ----
/// May this slot be used at this store on this day? (active, runs that weekday, offered at the store)
bool slotFits(Map<String, dynamic> slot, Object? store, String day) {
  if (slot['isActive'] != true) return false;
  final days = slot['days'];
  if (day.isNotEmpty && days is List && !days.map(toInt).contains(DateTime.parse('${day}T12:00:00Z').weekday % 7)) return false;
  final own = asList(slot['locations']).where((l) => l['locationId'] == store).firstOrNull;
  if (own != null) return toInt(own['maxBookings']) > 0;
  return slot['allLocations'] != false;
}

class _ScheduleSheet extends ConsumerStatefulWidget {
  const _ScheduleSheet({required this.order});
  final Order order;

  @override
  ConsumerState<_ScheduleSheet> createState() => _ScheduleSheetState();
}

class _ScheduleSheetState extends ConsumerState<_ScheduleSheet> {
  Order get o => widget.order;
  late final bool _pickup = !isOffline(o) && const ['pending', 'confirmed', 'pickup_scheduled'].contains(o['status']);
  late final String _wasDay = validDay(o['pickupDate']), _wasSlot = str(o['timeSlotId']), _wasDue = validDay(o['estimatedDeliveryDate']);
  late final String _wasTime = timeLabel(o['dueTime']).isEmpty ? '' : str(o['dueTime']).substring(0, 5);
  late String _day = _wasDay, _slot = _wasSlot, _due = _wasDue, _time = _wasTime;
  String _note = '';
  List<Map<String, dynamic>>? _slots;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (_pickup) _loadSlots();
  }

  Future<void> _loadSlots() async {
    try {
      final list = (await ref.read(apiProvider).get('/admin/pickup/slots')).list;
      if (mounted) setState(() => _slots = list);
    } catch (e) {
      if (mounted) {
        setState(() {
          _slots = const [];
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  bool get _changed => _day != _wasDay || _slot != _wasSlot || _due != _wasDue || _time != _wasTime;

  String get _createdDay {
    final d = parseDate(o['createdAt'] ?? o['created_at']);
    return d == null ? '' : istToday(d);
  }

  /// Due on or after the day the order was placed and its pickup day
  String get _minDue {
    final days = [_createdDay, _day].where((d) => d.isNotEmpty).toList()..sort();
    return days.isEmpty ? '' : days.last;
  }

  String? get _problem {
    if (_day != _wasDay && _day.compareTo(istToday()) < 0) return 'The pickup date must be today or later.';
    if ((_due != _wasDue || _day != _wasDay) && _due.isNotEmpty && _due.compareTo(_minDue) < 0) {
      return "The due date can't be before ${_minDue == _createdDay ? 'the day the order was placed' : 'the pickup date'} (${dayWord(_minDue)}).";
    }
    if (_time.isNotEmpty && _due.isEmpty) return 'Set a due date for the time.';
    return null;
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await ref.read(apiProvider).patch('/admin/bookings/${o['id']}/schedule', {
        if (_day != _wasDay) 'pickupDate': _day,
        if (_slot != _wasSlot) 'timeSlotId': _slot,
        if (_due != _wasDue && _due.isNotEmpty) 'dueDate': _due,
        if (_time != _wasTime) 'dueTime': _time.isEmpty ? null : _time,
        if (_note.trim().isNotEmpty) 'note': _note.trim(),
      });
      if (!mounted) return;
      toast(context, r.message.isEmpty ? 'Dates of #${o['orderNumber']} updated' : r.message);
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final fits = (_slots ?? const []).where((s) => slotFits(s, o['locationId'], _day)).toList();
    final names = {for (final s in fits) str(s['id']): str(s['label'])};
    // The order's own slot stays listed when it no longer fits, so the form never changes it silently
    if (_slot.isNotEmpty && !names.containsKey(_slot)) {
      final own = (_slots ?? const []).where((s) => s['id'] == _slot).firstOrNull ?? asMap(o['timeSlot']);
      names[_slot] = '${str(own['label'])} (current)';
    }
    final off = _slots != null && _slot.isNotEmpty && !fits.any((s) => s['id'] == _slot);
    final problem = _changed ? _problem : null;
    return SheetFrame(
      title: 'Edit dates',
      subtitle: 'Order #${o['orderNumber']} · recorded in its history',
      footer: BusyButton(label: 'Save dates', busy: _busy, onPressed: _changed && problem == null ? _save : null),
      children: [
        if (_pickup) ...[
          DateField(label: 'Pickup date', value: _day, min: istToday(), onChanged: (v) => setState(() => _day = v)),
          AppDropdown<String>(
            label: 'Pickup slot',
            hint: _slots == null ? 'Loading slots…' : 'Choose a slot',
            value: _slot.isEmpty ? null : _slot,
            options: names,
            onChanged: (v) => setState(() => _slot = v ?? _slot),
          ),
          if (_slots != null && names.isEmpty) const Banner2('No slot runs at this store on that day.'),
          if (off) const Banner2("This slot isn't offered at this store on that day. Choose another, or keep it on purpose."),
        ],
        FieldRow([
          DateField(label: isOffline(o) ? 'Collection date' : 'Due back', value: _due, min: _minDue, onChanged: (v) => setState(() => _due = v)),
          TimeField(label: 'Time', value: _time, clearable: true, onChanged: (v) => setState(() => _time = v)),
        ]),
        AppField(label: 'Note (optional)', maxLines: 2, maxLength: 255, hint: 'e.g. Customer asked for Saturday', onChanged: (v) => _note = v),
        if (problem != null) Banner2(problem),
        if (_error != null) Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded),
      ],
    );
  }
}
