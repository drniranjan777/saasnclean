import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// The reports this user can open: { groups: [{ key, title }], reports: [{ key, title, group, description, uses… }] }
final reportListProvider = FutureProvider.autoDispose((ref) async {
  ref.watch(sessionProvider.select((s) => s.user?.id));
  reloadWhenBack(ref);
  return (await ref.watch(apiProvider).get('/admin/reports')).map;
});

typedef ReportQuery = ({String key, String from, String to, String group, String type});

final reportProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, ReportQuery>((ref, q) async {
  ref.watch(storeScopeProvider);
  reloadWhenBack(ref);
  final res = await ref.watch(apiProvider).get('/admin/reports/${Uri.encodeComponent(q.key)}', query: {'from': q.from, 'to': q.to, 'group': q.group, 'type': q.type});
  return res.map;
});

const _icons = <String, (IconData, Tone)>{
  'sales': (Icons.trending_up_rounded, Tone.blue),
  'payments': (Icons.payments_outlined, Tone.green),
  'dues': (Icons.pending_actions_rounded, Tone.amber),
  'refunds': (Icons.undo_rounded, Tone.red),
  'gst': (Icons.account_balance_outlined, Tone.violet),
  'orders': (Icons.receipt_long_outlined, Tone.blue),
  'turnaround': (Icons.timer_outlined, Tone.sky),
  'cancellations': (Icons.cancel_outlined, Tone.red),
  'services': (Icons.dry_cleaning_outlined, Tone.sky),
  'customers': (Icons.people_outline_rounded, Tone.green),
  'promos': (Icons.local_offer_outlined, Tone.orange),
  'partners': (Icons.two_wheeler_rounded, Tone.orange),
  'staff': (Icons.badge_outlined, Tone.violet),
  'stores': (Icons.storefront_outlined, Tone.blue),
};
(IconData, Tone) reportIcon(Object? key) => _icons[key] ?? (Icons.bar_chart_rounded, Tone.slate);

/// Which store the figures are for; the owner taps it to pick another (for the whole app, as on the dashboard).
class StorePill extends ConsumerWidget {
  const StorePill({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stores = ref.watch(storesProvider).value ?? const [];
    final owner = ref.watch(sessionProvider).user?.isOwner ?? false;
    final change = owner && stores.length > 1;
    final style = context.text.labelLarge?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy);
    return AppCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      onTap: change ? () => _pick(context, ref, stores) : null,
      child: Row(children: [
        const Icon(Icons.storefront_rounded, size: 20, color: AppColors.blue),
        const SizedBox(width: 9),
        Expanded(child: Text(ref.watch(storeNameProvider), maxLines: 1, overflow: TextOverflow.ellipsis, style: style)),
        if (change) ...[
          Text('Change', style: context.text.labelMedium?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w700)),
          const Icon(Icons.expand_more_rounded, size: 20, color: AppColors.blue),
        ],
      ]),
    );
  }

  Future<void> _pick(BuildContext context, WidgetRef ref, List<Map<String, dynamic>> stores) async {
    final now = ref.read(storeScopeProvider) ?? '';
    final id = await showAppSheet<String>(
      context,
      title: 'Show figures for',
      subtitle: 'Changes the store in the whole app',
      builder: (c, _) => [
        Column(children: [
          for (final (id, name) in [('', 'All stores'), for (final s in stores) (str(s['id']), str(s['name']))])
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(name, style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              trailing: id == now ? const Icon(Icons.check_circle_rounded, color: AppColors.blue) : null,
              onTap: () => Navigator.pop(c, id),
            ),
        ]),
      ],
    );
    if (id != null && context.mounted) ref.read(storeScopeProvider.notifier).pick(id.isEmpty ? null : id);
  }
}
