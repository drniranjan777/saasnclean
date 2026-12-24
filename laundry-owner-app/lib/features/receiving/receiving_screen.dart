import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';
import '../shared/status.dart';
import 'scan_tag.dart';

/// Orders matching a search; '' = the ones waiting to be counted or approved
final receivingQueueProvider = FutureProvider.autoDispose.family<List<Map<String, dynamic>>, String>((ref, q) async {
  ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/receiving/search', query: {'q': q})).list;
});

/// Clothes arriving at the store: find the bag, then count it.
class ReceivingScreen extends ConsumerStatefulWidget {
  const ReceivingScreen({super.key});

  @override
  ConsumerState<ReceivingScreen> createState() => _ReceivingScreenState();
}

class _ReceivingScreenState extends ConsumerState<ReceivingScreen> {
  String _q = '';
  int _scans = 0; // a new search box, showing the scanned code

  Future<void> _scan() async {
    final code = await scanTag(context);
    if (code == null || !mounted) return;
    setState(() {
      _q = code;
      _scans++;
    });
    try {
      final found = await ref.read(receivingQueueProvider(code).future);
      if (mounted && _q == code && found.length == 1) context.push(Routes.receivingSheet(str(found.single['id'])));
    } catch (_) {/* the list shows it */}
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(titleSpacing: 16, title: const Text('Receiving')),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: SearchBox(
              key: ValueKey(_scans),
              initial: _q,
              hint: 'Order no., mobile, name or tag',
              onChanged: (q) => setState(() => _q = q),
              trailing: IconButton(tooltip: 'Scan a tag', onPressed: _scan, icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.blue)),
            ),
          ),
          Expanded(
            child: AsyncBody(
              value: ref.watch(receivingQueueProvider(_q)),
              onRefresh: () => ref.refresh(receivingQueueProvider(_q).future),
              data: (rows) => PageList(children: _content(rows)),
            ),
          ),
        ]),
      );

  List<Widget> _content(List<Map<String, dynamic>> rows) {
    if (rows.isEmpty) {
      return [
        _q.isEmpty
            ? const EmptyState(icon: Icons.inventory_2_outlined, title: 'Nothing is waiting', message: 'Orders appear here once the partner picks them up.')
            : EmptyState(icon: Icons.search_off_rounded, title: 'No order found', message: 'Nothing matches “$_q”. Check the number, or search by mobile.'),
      ];
    }
    if (_q.isNotEmpty) return [for (final b in rows) _OrderCard(b)];
    final approve = rows.where((b) => b['verificationStatus'] == 'discrepancy').toList();
    final count = rows.where((b) => b['verificationStatus'] != 'discrepancy').toList();
    return [
      if (approve.isNotEmpty) ...[SectionTitle('Difference to approve (${approve.length})'), for (final b in approve) _OrderCard(b)],
      if (count.isNotEmpty) ...[SectionTitle('Ready to count (${count.length})'), for (final b in count) _OrderCard(b)],
    ];
  }
}

class _OrderCard extends ConsumerWidget {
  const _OrderCard(this.b);
  final Map<String, dynamic> b;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final check = str(b['verificationStatus']);
    final store = str(asMap(b['location'])['name']);
    final phone = formatPhone(b['customerPhone']);
    return AppCard(
      onTap: () => context.push(Routes.receivingSheet(str(b['id']))),
      borderColor: check == 'discrepancy' ? const Color(0xFFF0D493) : null,
      child: Row(children: [
        IconTile(
          check == 'discrepancy' ? Icons.difference_outlined : check.isEmpty ? Icons.shopping_bag_outlined : Icons.check_rounded,
          tone: check == 'discrepancy' ? Tone.amber : check.isEmpty ? Tone.blue : Tone.green,
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('#${b['orderNumber']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            Text([str(b['customerName']).isEmpty ? 'Customer' : str(b['customerName']), if (phone.isNotEmpty) phone].join(' · '),
                maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
            Text(
                [
                  b['orderType'] == 'offline' ? 'Store order' : 'App order',
                  if (ref.watch(storeScopeProvider) == null) store.isEmpty ? 'No store' : store,
                  timeAgo(b['created_at']),
                ].join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            const SizedBox(height: 7),
            Wrap(spacing: 6, runSpacing: 6, children: [
              StatusPill(b['status']),
              if (check.isNotEmpty) Pill(checkLabel(check), tone: check == 'discrepancy' ? Tone.amber : Tone.green),
            ]),
          ]),
        ),
        const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
      ]),
    );
  }
}

/// The count's result in plain words
String checkLabel(String verification) => switch (verification) {
      'discrepancy' => 'Count differs',
      'verified' => 'Counted, all match',
      'approved' => 'Difference approved',
      _ => humanize(verification),
    };
