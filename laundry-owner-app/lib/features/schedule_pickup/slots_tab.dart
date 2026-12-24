import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/status.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

bool _overlaps(Object e) => e is ApiException && e.message.startsWith('Overlaps');

/// A slot that shares its time with another one is saved only after a second yes. Null: not saved.
Future<ApiResult?> _saveSlot(BuildContext context, Future<ApiResult> Function(bool allowOverlap) send) async {
  try {
    return await send(false);
  } on ApiException catch (e) {
    if (!_overlaps(e) || !context.mounted) rethrow;
    if (!await confirm(context, title: 'Save anyway?', message: e.message, action: 'Save anyway')) return null;
    return send(true);
  }
}

/// Time slots customers choose from, and capacity for single dates.
class SlotsTab extends ConsumerWidget {
  const SlotsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final owner = ref.watch(pickupOwnerProvider);
    final stores = storeNames(ref);
    return AsyncBody(
      value: both(ref.watch(pickupSlotsProvider), ref.watch(slotOverridesProvider)),
      onRefresh: () => reload(ref, [pickupSlotsProvider, slotOverridesProvider]),
      data: (d) {
        final slots = d.$1.list, overrides = d.$2.list;
        return PageList(children: [
          if (!owner) const ReadOnlyNote(),
          Text("Customers see active slots for their date and store. A full slot is shown but can't be booked.", style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          if (slots.isEmpty) const EmptyState(icon: Icons.schedule_rounded, title: 'No time slots yet', message: 'Add one so customers can book.'),
          for (final s in slots) _SlotCard(s, owner: owner, stores: stores),
          if (owner) FilledButton.icon(onPressed: () => _editSlot(context, ref, stores), icon: const Icon(Icons.add_rounded, size: 20), label: const Text('Add time slot')),
          SectionCard(title: 'Capacity on specific dates', subtitle: "Replaces the slot's normal capacity for one date. 0 closes the slot.", icon: Icons.event_busy_outlined, children: [
            if (overrides.isEmpty) Text('No date has its own capacity.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
            for (final o in overrides) _OverrideRow(o, owner: owner),
            if (owner && slots.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: OutlinedButton.icon(onPressed: () => _editOverride(context, ref, slots, stores), icon: const Icon(Icons.add_rounded, size: 20), label: const Text('Set date capacity')),
              ),
          ]),
        ]);
      },
    );
  }
}

class _SlotCard extends ConsumerWidget {
  const _SlotCard(this.s, {required this.owner, required this.stores});
  final Map<String, dynamic> s;
  final bool owner;
  final Map<String, String> stores;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final on = s['isActive'] == true;
    final own = asList(s['locations']);
    final id = s['id'];
    final label = str(s['label']);

    Future<void> toggle() async {
      try {
        final saved = await _saveSlot(context, (allow) => ref.read(apiProvider).put('/admin/pickup/slots/$id', {'isActive': !on, 'allowOverlap': allow}));
        if (saved == null || !context.mounted) return;
        toast(context, on ? 'Slot switched off; customers no longer see it' : 'Slot switched on');
        refreshPickup(ref);
      } catch (e) {
        if (context.mounted) toastError(context, e);
      }
    }

    Future<void> remove() async {
      if (!await confirm(context, title: 'Delete the $label slot?', message: "A slot that orders have used can't be deleted; switch it off instead.", action: 'Delete', danger: true)) return;
      if (context.mounted) await savePickup(context, ref, 'Slot deleted', (api) => api.delete('/admin/pickup/slots/$id'));
    }

    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 10, 4, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(timeRange(s['startTime'], s['endTime']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: on ? AppColors.navy : AppColors.muted)),
              if (label != autoSlotLabel(str(s['startTime']), str(s['endTime']))) Text(label, style: context.text.bodySmall),
            ]),
          ),
          if (owner) ...[
            Semantics(label: '$label is active', child: Switch(value: on, onChanged: (_) => toggle())),
            EditMenu(name: label, onEdit: () => _editSlot(context, ref, stores, s), onDelete: remove),
          ] else
            Padding(padding: const EdgeInsets.only(right: 10), child: Pill(on ? 'Active' : 'Off', tone: on ? Tone.green : Tone.slate)),
        ]),
        IconLine(Icons.calendar_today_rounded, daysText(s['days'])),
        IconLine(Icons.storefront_outlined, s['allLocations'] == true ? 'All stores' : plural(own.where((l) => toInt(l['maxBookings']) > 0).length, 'store')),
        const SizedBox(height: 8),
        Wrap(spacing: 6, runSpacing: 6, children: [
          Pill('${s['maxBookings']} pickups a day', tone: Tone.blue),
          if (toInt(s['upcomingBookings']) > 0) Pill('${s['upcomingBookings']} upcoming', tone: Tone.orange),
          for (final l in own) Pill('${stores[l['locationId']] ?? 'Store'}: ${toInt(l['maxBookings']) == 0 ? 'not offered' : l['maxBookings']}'),
        ]),
      ]),
    );
  }
}

class _OverrideRow extends ConsumerWidget {
  const _OverrideRow(this.o, {required this.owner});
  final Map<String, dynamic> o;
  final bool owner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final n = toInt(o['maxBookings']);
    final store = str(asMap(o['location'])['name']);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(dayWord(str(o['date'])), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            Text([str(asMap(o['timeSlot'])['label']), store.isEmpty ? 'All stores' : store, if (str(o['reason']).isNotEmpty) str(o['reason'])].join(' · '),
                style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ),
        const SizedBox(width: 8),
        Pill(n == 0 ? 'Closed' : plural(n, 'pickup'), tone: n == 0 ? Tone.red : Tone.blue),
        if (owner)
          IconButton(
            tooltip: 'Remove, back to the normal capacity',
            icon: const Icon(Icons.delete_outline_rounded, size: 20, color: AppColors.red),
            onPressed: () async {
              if (!await confirm(context, title: 'Use the normal capacity on ${dayWord(str(o['date']))}?', action: 'Remove', danger: true)) return;
              if (context.mounted) await savePickup(context, ref, 'Back to the normal capacity', (api) => api.delete('/admin/pickup/slot-overrides/${o['id']}'));
            },
          ),
      ]),
    );
  }
}

Future<void> _editSlot(BuildContext context, WidgetRef ref, Map<String, String> stores, [Map<String, dynamic>? s]) async {
  var start = s == null ? '09:00' : str(s['startTime']);
  var end = s == null ? '11:00' : str(s['endTime']);
  var label = str(s?['label']);
  // A label made from the old times isn't kept: it would be wrong once the times change
  if (s != null && label == autoSlotLabel(start, end)) label = '';
  var max = s == null ? '20' : '${toInt(s['maxBookings'])}';
  var days = s == null ? [0, 1, 2, 3, 4, 5, 6] : toDays(s['days']);
  var all = s == null || s['allLocations'] == true;
  var active = s == null || s['isActive'] == true;
  final own = {for (final l in asList(s?['locations'])) str(l['locationId']): '${toInt(l['maxBookings'])}'};

  final saved = await showFormSheet(
    context,
    title: s == null ? 'Add time slot' : 'Edit time slot',
    subtitle: 'Orders already booked keep their slot.',
    action: s == null ? 'Add slot' : 'Save slot',
    problem: () {
      if (start.compareTo(end) >= 0) return 'The start time must be before the end time';
      if (days.isEmpty) return 'Choose at least one day';
      if (max.isEmpty) return 'Enter how many pickups fit in a day';
      if ([max, ...own.values].any((v) => v.isNotEmpty && int.parse(v) > 10000)) return 'Capacity can be at most 10000';
      return null;
    },
    fields: (c, set) => [
      FieldRow([
        TimeField(label: 'Start', value: start, onChanged: (v) => set(() => start = v)),
        TimeField(label: 'End', value: end, onChanged: (v) => set(() => end = v)),
      ]),
      Labeled('Offered on', DayPicker(value: days, onChanged: (v) => set(() => days = v))),
      AppField(label: 'Pickups per day, per store', initial: max, kind: FieldKind.integer, maxLength: 5, onChanged: (v) => set(() => max = v)),
      AppField(label: 'Label (optional)', initial: label, maxLength: 60, hint: autoSlotLabel(start, end), onChanged: (v) => label = v),
      SwitchRow(title: 'Active', subtitle: 'Customers only see active slots.', value: active, onChanged: (v) => set(() => active = v)),
      SwitchRow(title: 'All stores', subtitle: 'Off: only stores with their own capacity below.', value: all, onChanged: (v) => set(() => all = v)),
      Labeled(
        'Store capacity (optional)',
        Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text("Leave empty to use ${max.isEmpty ? 0 : max} a day. 0 means the store doesn't offer this slot.", style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
          for (final l in stores.entries)
            Padding(padding: const EdgeInsets.only(top: 10), child: AppField(label: l.value, initial: own[l.key] ?? '', kind: FieldKind.integer, maxLength: 5, onChanged: (v) => own[l.key] = v)),
        ]),
      ),
    ],
    onSave: () async {
      Future<ApiResult> send(bool allow) {
        final body = {
          if (label.trim().isNotEmpty) 'label': label.trim(),
          'startTime': start,
          'endTime': end,
          'maxBookings': int.parse(max),
          'days': days,
          'allLocations': all,
          'isActive': active,
          'allowOverlap': allow,
          'locations': [for (final id in stores.keys) {'locationId': id, 'maxBookings': int.tryParse(own[id] ?? '')}],
        };
        final api = ref.read(apiProvider);
        return s == null ? api.post('/admin/pickup/slots', body) : api.put('/admin/pickup/slots/${s['id']}', body);
      }

      if (await _saveSlot(context, send) == null) throw ApiException('Not saved. Change the times so that the slots don\'t overlap.');
      return s == null ? 'Slot added' : 'Slot saved';
    },
  );
  if (saved && context.mounted) refreshPickup(ref);
}

Future<void> _editOverride(BuildContext context, WidgetRef ref, List<Map<String, dynamic>> slots, Map<String, String> stores) async {
  final tomorrow = addDays(istToday(), 1);
  String? slot = str((slots.where((s) => s['isActive'] == true).firstOrNull ?? slots.first)['id']);
  var date = tomorrow, store = '', max = '0', reason = '';
  final saved = await showFormSheet(
    context,
    title: 'Capacity on a date',
    problem: () => max.isEmpty ? 'Enter how many pickups fit that day (0 closes the slot)' : int.parse(max) > 10000 ? 'Capacity can be at most 10000' : null,
    fields: (c, set) => [
      AppDropdown<String>(
          label: 'Time slot', value: slot, options: {for (final s in slots) str(s['id']): '${s['label']}${s['isActive'] == true ? '' : ' (off)'}'}, onChanged: (v) => set(() => slot = v)),
      DateField(label: 'Date', value: date, min: tomorrow, onChanged: (v) => set(() => date = v)),
      AppDropdown<String>(label: 'Store', value: store, options: {'': 'All stores', ...stores}, onChanged: (v) => set(() => store = v ?? '')),
      AppField(label: 'Pickups that day', initial: max, kind: FieldKind.integer, maxLength: 5, helper: '0 = closed or full', onChanged: (v) => max = v),
      AppField(label: 'Reason (only your team sees it)', hint: 'e.g. Rider on leave', maxLength: 255, onChanged: (v) => reason = v),
    ],
    onSave: () async {
      await ref.read(apiProvider).put('/admin/pickup/slot-overrides',
          {'timeSlotId': slot, 'date': date, 'locationId': store.isEmpty ? null : store, 'maxBookings': int.parse(max), 'reason': reason.trim()});
      return int.parse(max) == 0 ? 'Slot closed for that date' : 'Capacity set for that date';
    },
  );
  if (saved && context.mounted) refreshPickup(ref);
}
