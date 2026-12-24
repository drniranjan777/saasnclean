import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

/// The coming six weeks as customers see them. The owner taps a date to close or open it.
class DatesTab extends ConsumerStatefulWidget {
  const DatesTab({super.key});

  @override
  ConsumerState<DatesTab> createState() => _DatesTabState();
}

class _DatesTabState extends ConsumerState<DatesTab> {
  late String _store = ref.read(storeScopeProvider) ?? '';

  @override
  Widget build(BuildContext context) {
    final owner = ref.watch(pickupOwnerProvider);
    final names = storeNames(ref);
    return AsyncBody(
      value: both(both(ref.watch(pickupSettingsProvider), ref.watch(dateExceptionsProvider)), ref.watch(pickupStoresProvider)),
      onRefresh: () => reload(ref, [pickupSettingsProvider, dateExceptionsProvider, pickupStoresProvider]),
      data: (d) {
        final settings = d.$1.$1.map, exceptions = d.$1.$2.list;
        final own = toInt([...d.$2.list, ...?ref.watch(storesProvider).value].where((l) => l['id'] == _store).firstOrNull?['maxAdvanceDays']);
        final window = own > 0 ? own : toInt(settings['maxAdvanceDays']);
        final days = pickupCalendar(settings: settings, exceptions: exceptions, store: _store, windowDays: window);
        final listed = [for (final x in exceptions) if (_store.isEmpty || x['locationId'] == null || x['locationId'] == _store) x];
        final at = _store.isEmpty ? '' : ' at ${names[_store] ?? 'this store'}';
        return PageList(children: [
          if (!owner) const ReadOnlyNote(),
          if (owner && names.length > 1)
            AppDropdown<String>(label: 'Dates for', value: _store, options: {'': 'All stores', ...names}, onChanged: (v) => setState(() => _store = v ?? '')),
          SectionCard(
            title: 'Pickup calendar',
            subtitle: 'Customers can book up to ${plural(window, 'day')} ahead$at.${owner ? ' Tap a date to close or open it.' : ''}',
            icon: Icons.calendar_month_rounded,
            children: [_Calendar(days: days, onTap: owner ? (day) => _edit(day, at) : null), const SizedBox(height: 14), const _Legend()],
          ),
          SectionCard(title: 'Holidays & exceptions', subtitle: 'Dates that differ from the weekly schedule.', icon: Icons.event_note_outlined, children: [
            if (listed.isEmpty) Text('None coming up.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
            for (final x in listed) _ExceptionRow(x, owner: owner),
          ]),
        ]);
      },
    );
  }

  Future<void> _edit(PickupDay day, String at) async {
    final existing = _store.isEmpty ? day.shared : day.own;
    var open = existing?['isOpen'] == true;
    var reason = str(existing?['reason']);
    final saved = await showFormSheet(
      context,
      title: formatDate(day.date),
      subtitle: at.isEmpty ? "For all stores (a store's own setting wins)" : 'Only$at',
      fields: (c, set) => [
        Segmented(value: open, options: const {false: 'Closed', true: 'Open'}, onChanged: (v) => set(() => open = v)),
        Text(open ? "Customers can book this date even if it's a closed weekday." : "A holiday or blocked date: customers can't book it.",
            style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
        AppField(label: 'Reason shown to customers', initial: reason, hint: open ? 'Special opening' : 'e.g. Diwali holiday', maxLength: 255, onChanged: (v) => reason = v),
        const Banner2('Bookings already made for this date are not cancelled automatically.'),
      ],
      onSave: () async {
        await ref
            .read(apiProvider)
            .put('/admin/pickup/date-exceptions', {'date': day.date, 'locationId': _store.isEmpty ? null : _store, 'isOpen': open, 'reason': reason.trim()});
        return open ? 'Date opened for pickups' : 'Date closed for pickups';
      },
    );
    if (saved && mounted) refreshPickup(ref);
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.days, required this.onTap});
  final List<PickupDay> days;
  final ValueChanged<PickupDay>? onTap;

  @override
  Widget build(BuildContext context) {
    final cells = <Widget>[
      for (final w in weekdays) Center(child: Text(w, style: context.text.labelSmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w700))),
      for (var i = 0; i < weekdayOf(days.first.date); i++) const SizedBox(),
      for (final d in days) _cell(context, d),
    ];
    return Column(children: [
      for (var i = 0; i < cells.length; i += 7)
        SizedBox(
          height: i == 0 ? 24 : 54,
          child: Row(children: [for (var c = i; c < i + 7; c++) Expanded(child: Padding(padding: const EdgeInsets.all(2), child: c < cells.length ? cells[c] : const SizedBox()))]),
        ),
    ]);
  }

  Widget _cell(BuildContext context, PickupDay d) {
    final (color, icon) = switch (d.kind) {
      DayKind.closed => (Tone.red, Icons.close_rounded),
      DayKind.opened => (Tone.green, Icons.check_rounded),
      DayKind.open => (null, null),
      _ => (Tone.slate, null),
    };
    final month = d.date == days.first.date || d.date.endsWith('-01');
    final tap = onTap == null || d.kind == DayKind.today ? null : () => onTap!(d);
    return Semantics(
      button: tap != null,
      label: '${formatDate(d.date)}, ${d.beyond ? 'after the booking window' : d.label}',
      excludeSemantics: true,
      child: Tooltip(
        message: d.beyond ? 'After the booking window' : d.label,
        child: Opacity(
          opacity: d.beyond ? 0.45 : 1,
          child: Material(
            color: color?.tint ?? Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: color == null ? AppColors.border : color.tint)),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: tap,
              child: SizedBox.expand(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    if (month) Text(formatDate(d.date).split(' ')[1], style: context.text.labelSmall?.copyWith(fontSize: 10, color: AppColors.accentDeep, fontWeight: FontWeight.w800)),
                    Text('${int.parse(d.date.substring(8))}', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: color?.color ?? AppColors.navy)),
                    if (icon != null) Icon(icon, size: 13, color: color!.color),
                  ]),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend();

  @override
  Widget build(BuildContext context) => const Wrap(spacing: 6, runSpacing: 6, children: [
        Pill('Holiday or closed', tone: Tone.red, icon: Icons.close_rounded),
        Pill('Opened specially', tone: Tone.green, icon: Icons.check_rounded),
        Pill('Not bookable'),
        Pill('Pale: after the booking window'),
      ]);
}

class _ExceptionRow extends ConsumerWidget {
  const _ExceptionRow(this.x, {required this.owner});
  final Map<String, dynamic> x;
  final bool owner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final open = x['isOpen'] == true;
    final store = str(asMap(x['location'])['name']);
    final day = dayWord(str(x['date']));
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(day, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            Text([if (str(x['reason']).isNotEmpty) str(x['reason']), store.isEmpty ? 'All stores' : store].join(' · '), style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ),
        const SizedBox(width: 8),
        Pill(open ? 'Open' : 'Closed', tone: open ? Tone.green : Tone.red),
        if (owner)
          IconButton(
            tooltip: 'Remove, back to the weekly schedule',
            icon: const Icon(Icons.delete_outline_rounded, size: 20, color: AppColors.red),
            onPressed: () async {
              if (!await confirm(context, title: 'Use the weekly schedule on $day?', action: 'Remove', danger: true)) return;
              if (context.mounted) await savePickup(context, ref, 'Back to the weekly schedule', (api) => api.delete('/admin/pickup/date-exceptions/${x['id']}'));
            },
          ),
      ]),
    );
  }
}
