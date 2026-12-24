import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

const _timezones = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'];

/// Switches, booking window, working days, and the text customers read before booking.
class SettingsTab extends ConsumerWidget {
  const SettingsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => AsyncBody(
        value: ref.watch(pickupSettingsProvider),
        onRefresh: () => reload(ref, [pickupSettingsProvider]),
        // A new form when the saved settings change
        data: (d) => _Form(d.map, key: ValueKey(d.map['updated_at'] ?? d.map['updatedAt']), readOnly: !ref.watch(pickupOwnerProvider)),
      );
}

class _Form extends ConsumerStatefulWidget {
  const _Form(this.saved, {super.key, required this.readOnly});
  final Map<String, dynamic> saved;
  final bool readOnly;

  @override
  ConsumerState<_Form> createState() => _FormState();
}

class _FormState extends ConsumerState<_Form> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true; // what was typed stays while looking at another tab

  Map<String, dynamic> get s => widget.saved;
  late bool _enabled = s['enabled'] == true;
  late bool _bulk = s['bulkEnabled'] == true;
  late String _min = '${toInt(s['minAdvanceDays'])}';
  late String _max = '${toInt(s['maxAdvanceDays'])}';
  late String _zone = str(s['timezone']);
  late List<int> _days = toDays(s['workingDays']);
  late String _instructions = str(s['instructions']);
  late String _policies = str(s['policies']);
  bool _busy = false;

  String? get _problem {
    final min = int.tryParse(_min) ?? 0, max = int.tryParse(_max) ?? 0;
    if (min < 1 || min > 30) return 'The earliest pickup must be 1 to 30 days ahead.';
    if (max < 1 || max > 90) return 'Customers can book 1 to 90 days ahead.';
    if (max < min) return "The booking window can't be shorter than the earliest pickup.";
    if (_days.isEmpty) return 'Choose at least one working day.';
    return null;
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    await savePickup(
        context,
        ref,
        'Schedule Pickup settings saved',
        (api) => api.put('/admin/pickup/settings', {
              'enabled': _enabled,
              'bulkEnabled': _bulk,
              'minAdvanceDays': int.parse(_min),
              'maxAdvanceDays': int.parse(_max),
              'timezone': _zone,
              'workingDays': _days,
              'instructions': _instructions,
              'policies': _policies,
            }));
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final ro = widget.readOnly;
    final problem = _problem;
    final today = str(s['today']);
    final on = _enabled && _bulk;
    return PageList(children: [
      if (ro) const ReadOnlyNote(),
      SectionCard(title: 'Availability', subtitle: "Turning bookings off doesn't affect existing ones.", icon: Icons.toggle_on_outlined, children: [
        SwitchRow(
            title: 'Schedule Pickup',
            subtitle: 'Shows the Book Pickup card in the customer app and accepts bookings.',
            value: _enabled,
            onChanged: ro ? null : (v) => setState(() => _enabled = v)),
        SwitchRow(
            title: 'Bulk order bookings',
            subtitle: 'Bulk pickups, counted and billed at the store after pickup.',
            value: _bulk,
            onChanged: ro ? null : (v) => setState(() => _bulk = v)),
      ]),
      SectionCard(title: 'Booking window', subtitle: 'Same-day pickup is never offered.', icon: Icons.date_range_rounded, children: [
        AppField(
            label: 'Earliest pickup (days ahead)', initial: _min, helper: '1 = tomorrow', kind: FieldKind.integer, maxLength: 2, enabled: !ro, onChanged: (v) => setState(() => _min = v)),
        const SizedBox(height: 14),
        AppField(
            label: 'Book up to (days ahead)',
            initial: _max,
            helper: 'Stores can have a shorter window',
            kind: FieldKind.integer,
            maxLength: 2,
            enabled: !ro,
            onChanged: (v) => setState(() => _max = v)),
        const SizedBox(height: 14),
        AppDropdown<String>(
            label: 'Business timezone', value: _zone, enabled: !ro, options: {for (final z in {str(s['timezone']), ..._timezones}) z: z}, onChanged: (v) => setState(() => _zone = v ?? _zone)),
        const SizedBox(height: 14),
        Labeled('Working days', DayPicker(value: _days, onChanged: ro ? null : (v) => setState(() => _days = v))),
        const SizedBox(height: 6),
        Text('A closed day can still be opened for a single date on the Dates tab.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
      ]),
      SectionCard(title: 'Text for customers', subtitle: 'Shown on the pickup review screen in the app.', icon: Icons.notes_rounded, children: [
        AppField(label: 'Instructions', initial: _instructions, maxLines: 3, maxLength: 2000, enabled: !ro, onChanged: (v) => _instructions = v),
        const SizedBox(height: 14),
        AppField(label: 'Policies', initial: _policies, helper: 'One rule per line; each line becomes a bullet.', maxLines: 6, maxLength: 4000, enabled: !ro, onChanged: (v) => _policies = v),
      ]),
      if (problem != null)
        Banner2(problem, tone: Tone.red, icon: Icons.error_outline_rounded)
      else
        SectionCard(title: 'What customers see', subtitle: 'With these settings, before holidays and store rules.', icon: Icons.phone_iphone_rounded, children: [
          KeyValue('Earliest pickup', formatDate(addDays(today, int.parse(_min)))),
          KeyValue('Latest pickup', formatDate(addDays(today, int.parse(_max)))),
          KeyValue('Book Pickup card', on ? 'Shown in the app' : 'Hidden, bookings paused', color: on ? AppColors.green : AppColors.red),
        ]),
      if (!ro) BusyButton(label: 'Save settings', busy: _busy, onPressed: problem == null ? _save : null),
    ]);
  }
}
