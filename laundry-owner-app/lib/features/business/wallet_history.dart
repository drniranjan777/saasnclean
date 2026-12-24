import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';

typedef CreditPage = ({List<Map<String, dynamic>> rows, int total});

/// Credits and debits given by the owner, newest first, 20 at a time.
class CreditHistory extends AsyncNotifier<CreditPage> {
  static const _size = 20;

  Future<CreditPage> _load(int page) async {
    final m = (await ref.read(apiProvider).get('/admin/wallet/credit-history', query: {'page': page, 'limit': _size})).map;
    return (rows: asList(m['transactions']), total: toInt(m['total']));
  }

  @override
  Future<CreditPage> build() => _load(1);

  Future<void> more() async {
    final now = await future;
    final next = await _load(now.rows.length ~/ _size + 1);
    if (!ref.mounted) return;
    // New entries push older ones onto the next page, so some may come twice
    final have = {for (final r in now.rows) r['id']};
    state = AsyncData((rows: [...now.rows, for (final r in next.rows) if (!have.contains(r['id'])) r], total: next.total));
  }
}

final creditHistoryProvider = AsyncNotifierProvider.autoDispose<CreditHistory, CreditPage>(CreditHistory.new);

class CreditHistoryCard extends ConsumerStatefulWidget {
  const CreditHistoryCard({super.key});

  @override
  ConsumerState<CreditHistoryCard> createState() => _CreditHistoryCardState();
}

class _CreditHistoryCardState extends ConsumerState<CreditHistoryCard> {
  bool _more = false;

  Future<void> _loadMore() async {
    setState(() => _more = true);
    try {
      await ref.read(creditHistoryProvider.notifier).more();
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    if (mounted) setState(() => _more = false);
  }

  @override
  Widget build(BuildContext context) => ref.watch(creditHistoryProvider).when(
        skipLoadingOnRefresh: true,
        loading: () => const SkeletonList(count: 3, height: 64),
        error: (e, _) => EmptyState(
            icon: Icons.cloud_off_rounded, title: "Couldn't load the history", message: ApiException.from(e).message, action: 'Try again', onAction: () => ref.invalidate(creditHistoryProvider)),
        data: (h) => h.rows.isEmpty
            ? const EmptyState(icon: Icons.history_rounded, title: 'No credits given yet')
            : AppCard(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  for (final (i, t) in h.rows.indexed) ...[if (i > 0) const Divider(), _row(context, t)],
                  if (h.rows.length < h.total)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: OutlinedButton(onPressed: _more ? null : _loadMore, child: Text(_more ? 'Loading…' : 'Load more (${h.total - h.rows.length})')),
                    ),
                ]),
              ),
      );

  Widget _row(BuildContext context, Map<String, dynamic> t) {
    final debit = t['type'] == 'debit';
    final small = context.text.bodySmall?.copyWith(color: AppColors.muted);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Avatar(str(t['userName']), size: 38),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(str(t['userName']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            Text(creditReason(t['description']), style: context.text.bodySmall),
            Text([formatPhone(t['userPhone']), formatDateTime(t['createdAt'])].where((x) => x.isNotEmpty).join(' · '), style: small?.copyWith(fontSize: 11)),
          ]),
        ),
        const SizedBox(width: 10),
        Text('${debit ? '−' : '+'}${rupees(t['amount'])}', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: debit ? AppColors.red : AppColors.green)),
      ]),
    );
  }
}
