import 'package:flutter/material.dart';

import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// First and last day, inclusive; '' = open on that side
typedef DayRange = ({String from, String to});
const anyDay = (from: '', to: '');

/// The usual choices, by name
Map<String, DayRange> dayPresets(String today) => {
      'Any date': anyDay,
      'Today': (from: today, to: today),
      'Yesterday': (from: addDays(today, -1), to: addDays(today, -1)),
      'Last 7 days': (from: addDays(today, -6), to: today),
      'This month': (from: '${today.substring(0, 7)}-01', to: today),
    };

/// Choices for what is still to come (pickups)
Map<String, DayRange> comingPresets(String today) => {
      'Next 14 days': (from: today, to: addDays(today, 14)),
      'Today': (from: today, to: today),
      'Tomorrow': (from: addDays(today, 1), to: addDays(today, 1)),
      'Any date': anyDay,
    };

/// "Last 7 days", "12 Dec 2026 – 20 Dec 2026", "From 12 Dec 2026"
String rangeLabel(DayRange r, {String? today, Map<String, DayRange> Function(String today) presets = dayPresets}) {
  for (final e in presets(today ?? istToday()).entries) {
    if (e.value == r) return e.key;
  }
  if (r.from == r.to) return formatDate(r.from);
  if (r.to.isEmpty) return 'From ${formatDate(r.from)}';
  if (r.from.isEmpty) return 'Until ${formatDate(r.to)}';
  return '${formatDate(r.from)} – ${formatDate(r.to)}';
}

/// Preset chips and two dates, for a filter sheet.
class DayRangeFields extends StatelessWidget {
  const DayRangeFields({super.key, required this.value, required this.onChanged, this.presets = dayPresets});
  final Map<String, DayRange> Function(String today) presets;
  final DayRange value;
  final ValueChanged<DayRange> onChanged;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Wrap(spacing: 8, runSpacing: 4, children: [
          for (final e in presets(istToday()).entries) ChoiceChip(label: Text(e.key), selected: e.value == value, onSelected: (_) => onChanged(e.value)),
        ]),
        const SizedBox(height: 10),
        FieldRow([
          DateField(label: 'From', value: value.from, max: value.to, clearable: true, hint: 'Any', onChanged: (v) => onChanged((from: v, to: value.to))),
          DateField(label: 'To', value: value.to, min: value.from, clearable: true, hint: 'Any', onChanged: (v) => onChanged((from: value.from, to: v))),
        ]),
      ]);
}

/// Opens a filter sheet; the dot says that filters are on.
class FilterButton extends StatelessWidget {
  const FilterButton({super.key, required this.on, required this.onPressed});
  final bool on;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: on ? 'Filters (some are on)' : 'Filters',
        onPressed: onPressed,
        icon: Badge(isLabelVisible: on, smallSize: 9, child: const Icon(Icons.tune_rounded)),
      );
}

/// The filters that are on, each with a cross to drop it.
class ActiveFilters extends StatelessWidget {
  const ActiveFilters(this.filters, {super.key});
  final Map<String, VoidCallback> filters; // text → remove it

  @override
  Widget build(BuildContext context) => filters.isEmpty
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
          child: Wrap(spacing: 8, children: [
            for (final e in filters.entries)
              InputChip(
                label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 220), child: Text(e.key, overflow: TextOverflow.ellipsis, style: context.text.labelMedium)),
                onDeleted: e.value,
                deleteButtonTooltipMessage: 'Remove filter',
              ),
          ]),
        );
}
