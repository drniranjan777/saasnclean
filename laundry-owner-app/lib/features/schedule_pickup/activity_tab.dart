import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

const _entities = {
  '': 'Everything',
  'pickup_settings': 'Settings',
  'time_slot': 'Time slots',
  'slot_override': 'Date capacity',
  'date_exception': 'Holidays',
  'delivery_charge_rule': 'Charges',
  'location': 'Stores',
  'booking': 'Bills',
};

/// Who changed what, newest first (owner only).
class ActivityTab extends ConsumerStatefulWidget {
  const ActivityTab({super.key});

  @override
  ConsumerState<ActivityTab> createState() => _ActivityTabState();
}

class _ActivityTabState extends ConsumerState<ActivityTab> {
  String _entity = '';

  @override
  Widget build(BuildContext context) {
    final query = pageQuery('/admin/pickup/audit-logs', 'logs', {'entity': _entity, 'limit': 30});
    final stores = storeNames(ref);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ChipRow(padding: const EdgeInsets.fromLTRB(16, 10, 16, 0), value: _entity, options: _entities, onChanged: (v) => setState(() => _entity = v)),
      Expanded(
        child: AsyncBody(
          value: ref.watch(pagedProvider(query)),
          onRefresh: () => ref.refresh(pagedProvider(query).future),
          data: (p) => PageList(gap: 10, children: [
            if (p.rows.isEmpty) const EmptyState(icon: Icons.history_rounded, title: 'No activity yet', message: 'Every change to the pickup rules, and every pickup bill, is listed here.'),
            for (final l in p.rows) _LogCard(l, stores),
            ShowMore(query),
          ]),
        ),
      ),
    ]);
  }
}

class _LogCard extends StatelessWidget {
  const _LogCard(this.l, this.stores);
  final Map<String, dynamic> l;
  final Map<String, String> stores;

  @override
  Widget build(BuildContext context) {
    final actor = asMap(l['actor']);
    final who = actor.isEmpty ? 'System' : '${actor['name']} (${roleLabel(str(actor['role']))})';
    return AppCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(activityNames[l['action']] ?? humanize(str(l['action']).replaceAll('.', ' ')), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
        Text('$who · ${formatDateTime(l['created_at'] ?? l['createdAt'])}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        for (final c in activityChanges(l['before'], l['after'], stores: stores).take(8))
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(c, maxLines: 3, overflow: TextOverflow.ellipsis, style: context.text.bodySmall),
          ),
      ]),
    );
  }
}
