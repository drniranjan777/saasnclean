import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/date_range.dart';
import '../shared/paged.dart';
import 'invoice_card.dart';

const _tabs = {'all': 'All', 'paid': 'Paid', 'due': 'To pay', 'refunded': 'Refunded', 'cancelled': 'Cancelled'};
const _empty = {
  'all': 'No invoices',
  'paid': 'No paid invoices',
  'due': 'No invoices waiting for payment',
  'refunded': 'No refunded invoices',
  'cancelled': 'No cancelled invoices',
};

/// Every invoice of the store (the owner: of the picked store, or all), newest first.
class InvoicesScreen extends ConsumerStatefulWidget {
  const InvoicesScreen({super.key});

  @override
  ConsumerState<InvoicesScreen> createState() => _InvoicesScreenState();
}

class _InvoicesScreenState extends ConsumerState<InvoicesScreen> {
  String _q = '';
  String _tab = 'all';
  String _type = '';
  DayRange _days = anyDay;
  Map<String, dynamic> _counts = const {}; // the last ones known, so the chips don't flicker while loading

  Future<void> _filters() => showAppSheet<void>(
        context,
        title: 'Filter invoices',
        builder: (c, set) => [
          Labeled(
            'Orders',
            Segmented(
              value: _type,
              options: const {'': 'All', 'online': 'Online', 'offline': 'Offline'},
              onChanged: (v) => set(() => setState(() => _type = v)),
            ),
          ),
          Labeled('Invoice date', DayRangeFields(value: _days, onChanged: (v) => set(() => setState(() => _days = v)))),
        ],
        footer: (c, _) => FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Show invoices')),
      );

  @override
  Widget build(BuildContext context) {
    final query = pageQuery('/admin/invoices', 'invoices', {'search': _q, 'tab': _tab, 'dateFrom': _days.from, 'dateTo': _days.to, 'orderType': _type, 'limit': 25});
    final list = ref.watch(pagedProvider(query));
    if (list.value case final p?) _counts = asMap(p.last['counts']);
    final showStore = ref.watch(sessionProvider).user?.isOwner == true && ref.watch(storeScopeProvider) == null;
    return Scaffold(
      appBar: AppBar(title: const Text('Invoices'), actions: [FilterButton(on: _type.isNotEmpty || _days != anyDay, onPressed: _filters), const SizedBox(width: 4)]),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: SearchBox(hint: 'Invoice, order, name or mobile', onChanged: (q) => setState(() => _q = q))),
        ChipRow(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          value: _tab,
          options: {
            for (final t in _tabs.entries)
              if (t.key != 'refunded' || _tab == t.key || toInt(_counts[t.key]) > 0) t.key: _counts.isEmpty ? t.value : '${t.value} ${count(_counts[t.key])}',
          },
          onChanged: (v) => setState(() => _tab = v),
        ),
        ActiveFilters({
          if (_type.isNotEmpty) '${humanize(_type)} orders': () => setState(() => _type = ''),
          if (_days != anyDay) rangeLabel(_days): () => setState(() => _days = anyDay),
        }),
        Expanded(
          child: AsyncBody(
            value: list,
            onRefresh: () => ref.refresh(pagedProvider(query).future),
            data: (p) => PageList(children: [
              if (p.rows.isEmpty)
                EmptyState(
                  icon: Icons.receipt_long_outlined,
                  title: _empty[_tab]!,
                  message: _q.isNotEmpty ? 'Nothing here matches “$_q”.' : 'Invoices appear here once an order is billed.',
                  action: _tab != 'all' && toInt(_counts['all']) > 0 ? 'Show ${count(_counts['all'])} in All' : null,
                  onAction: () => setState(() => _tab = 'all'),
                )
              else if (_tab != 'cancelled')
                _Summary(asMap(p.last['summary'])),
              for (final i in p.rows) InvoiceCard(i, showStore: showStore),
              ShowMore(query),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// The money of what is listed (all pages of it).
class _Summary extends StatelessWidget {
  const _Summary(this.s);
  final Map<String, dynamic> s;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(gradient: AppColors.heroGradient, borderRadius: BorderRadius.circular(16)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final (label, amount) in [('Invoiced', s['invoiced']), (taxText('GST'), s['gst']), if (toNum(s['toCollect']) > 0) ('To collect', s['toCollect'])])
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: Colors.white)),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(rupees(amount), style: context.text.titleMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                ),
              ]),
            ),
        ]),
      );
}
