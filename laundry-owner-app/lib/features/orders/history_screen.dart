import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';
import 'order_card.dart';
import 'order_data.dart';
import 'order_logic.dart';

const _payments = {'': 'Any payment', 'paid': 'Paid', 'pending': 'Payment pending', 'failed': 'Payment failed', 'refunded': 'Refunded'};
const _methods = {'': 'Any method', 'cod': 'Cash', 'upi': 'UPI', 'card': 'Card', 'wallet': 'Wallet / pay later'};

/// Quick date ranges: label → (from, to)
Map<String, (String, String)> datePresets([String? now]) {
  final t = now ?? istToday();
  return {
    'All dates': ('', ''),
    'Today': (t, t),
    'Yesterday': (addDays(t, -1), addDays(t, -1)),
    'Last 7 days': (addDays(t, -6), t),
    'Last 30 days': (addDays(t, -29), t),
    'This month': ('${t.substring(0, 8)}01', t),
  };
}

String rangeLabel(String from, String to) {
  for (final e in datePresets().entries) {
    if (e.value == (from, to)) return e.key;
  }
  if (from.isNotEmpty && from == to) return dayWord(from);
  if (from.isNotEmpty && to.isNotEmpty) return '${dayWord(from)} – ${dayWord(to)}';
  return from.isNotEmpty ? 'From ${dayWord(from)}' : 'Until ${dayWord(to)}';
}

/// Finished orders, newest first. [initial] opens it filtered: status (a list, or "all" for open ones too), type,
/// payment, method, date / from / to, q.
class HistoryScreen extends ConsumerStatefulWidget {
  const HistoryScreen({super.key, this.initial = const {}});
  final Map<String, String> initial;

  @override
  ConsumerState<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends ConsumerState<HistoryScreen> {
  static const _tabs = {'delivered,collected': 'Completed', 'cancelled': 'Cancelled', 'delivered,collected,cancelled': 'All finished', 'all': 'All orders'};

  String _get(String k) => widget.initial[k] ?? '';
  late String _status = _get('status').isEmpty ? 'delivered,collected' : _get('status');
  late String _type = const ['online', 'offline'].contains(_get('type')) ? _get('type') : '';
  late String _payment = _payments.containsKey(_get('payment')) ? _get('payment') : '';
  late String _method = _methods.containsKey(_get('method')) ? _get('method') : '';
  late String _from = validDay(_get('from')).isEmpty ? validDay(_get('date')) : validDay(_get('from'));
  late String _to = validDay(_get('to')).isEmpty ? validDay(_get('date')) : validDay(_get('to'));
  late String _q = _get('q');

  int get _filters => [_type, _payment, _method, '$_from$_to'].where((s) => s.isNotEmpty).length;

  Future<void> _openFilters() async {
    var (type, payment, method, from, to) = (_type, _payment, _method, _from, _to);
    await showAppSheet<void>(
      context,
      title: 'Filter orders',
      builder: (c, set) => [
        Labeled('Placed', Wrap(spacing: 8, runSpacing: 4, children: [
          for (final e in datePresets().entries)
            ChoiceChip(label: Text(e.key), selected: e.value == (from, to), onSelected: (_) => set(() => (from, to) = e.value)),
        ])),
        FieldRow([
          DateField(label: 'From', value: from, max: istToday(), clearable: true, hint: 'Any day', onChanged: (v) => set(() {
            from = v;
            if (to.isNotEmpty && to.compareTo(v) < 0) to = v;
          })),
          DateField(label: 'To', value: to, min: from, max: istToday(), clearable: true, hint: 'Any day', onChanged: (v) => set(() => to = v)),
        ]),
        Labeled('Order type', Segmented<String>(value: type, options: const {'': 'All', 'online': 'App', 'offline': 'Store'}, onChanged: (v) => set(() => type = v))),
        FieldRow([
          AppDropdown<String>(label: 'Payment', value: payment, options: _payments, onChanged: (v) => set(() => payment = v ?? '')),
          AppDropdown<String>(label: 'Paid by', value: method, options: _methods, onChanged: (v) => set(() => method = v ?? '')),
        ]),
      ],
      footer: (c, set) => Row(children: [
        Expanded(child: OutlinedButton(onPressed: () => set(() => (type, payment, method, from, to) = ('', '', '', '', '')), child: const Text('Clear'))),
        const SizedBox(width: 12),
        Expanded(
          flex: 2,
          child: FilledButton(
            onPressed: () {
              setState(() {
                _type = type;
                _payment = payment;
                _method = method;
                _from = from;
                _to = to;
              });
              Navigator.pop(c);
            },
            child: const Text('Show orders'),
          ),
        ),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final query = pageQuery('/bookings', 'bookings', {
      'status': _status == 'all' ? '' : _status, 'search': _q, 'orderType': _type, 'paymentStatus': _payment, 'paymentMethod': _method, 'dateFrom': _from, 'dateTo': _to, 'limit': 25,
    });
    ref.listen(ordersVersionProvider, (_, _) => ref.invalidate(pagedProvider(query)));
    final counts = ref.watch(statusCountsProvider((type: _type, search: _q, payment: _payment, method: _method, from: _from, to: _to))).value;
    String withCount(String key, String label) {
      if (counts == null) return label;
      final n = key == 'all' ? counts.values.fold(0, (a, b) => a + b) : key.split(',').fold(0, (n, s) => n + (counts[s] ?? 0));
      return '$label  ${count(n)}';
    }

    final tabs = {
      if (!_tabs.containsKey(_status)) _status: Stage.values.where((s) => s.statuses.join(',') == _status).firstOrNull?.label ?? _status.split(',').map(statusLabel).join(', '),
      ..._tabs,
    };
    final active = <(String, VoidCallback)>[
      if (_from.isNotEmpty || _to.isNotEmpty) (rangeLabel(_from, _to), () => _from = _to = ''),
      if (_type.isNotEmpty) (_type == 'online' ? 'App orders' : 'Store orders', () => _type = ''),
      if (_payment.isNotEmpty) (_payments[_payment]!, () => _payment = ''),
      if (_method.isNotEmpty) ('By ${_methods[_method]}', () => _method = ''),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(_tabs.keys.take(3).contains(_status) ? 'Order history' : 'Orders'),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(122),
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
              child: Row(children: [
                Expanded(child: SearchBox(hint: 'Order number, name or phone', initial: _q, onChanged: (v) => setState(() => _q = v))),
                const SizedBox(width: 10),
                Badge(
                  isLabelVisible: _filters > 0,
                  label: Text('$_filters'),
                  backgroundColor: AppColors.accentDeep,
                  child: IconButton.outlined(
                    tooltip: 'Filters',
                    style: IconButton.styleFrom(minimumSize: const Size(48, 48), side: const BorderSide(color: AppColors.border), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                    onPressed: _openFilters,
                    icon: const Icon(Icons.tune_rounded, color: AppColors.blue),
                  ),
                ),
              ]),
            ),
            ChipRow<String>(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              value: _status,
              options: {for (final e in tabs.entries) e.key: withCount(e.key, e.value)},
              onChanged: (v) => setState(() => _status = v),
            ),
          ]),
        ),
      ),
      body: AsyncBody(
        value: ref.watch(pagedProvider(query)),
        skeleton: const SkeletonList(height: 180),
        onRefresh: () async {
          ref.invalidate(statusCountsProvider);
          try {
            final _ = await ref.refresh(pagedProvider(query).future);
          } catch (_) {/* shown by the page */}
        },
        data: (d) => PageList(children: [
          if (active.isNotEmpty)
            Wrap(spacing: 8, runSpacing: 4, children: [
              for (final (label, clear) in active) InputChip(label: Text(label), onDeleted: () => setState(clear), deleteButtonTooltipMessage: 'Remove this filter'),
            ]),
          if (d.rows.isEmpty)
            EmptyState(
              icon: Icons.inbox_outlined,
              title: _q.isNotEmpty ? 'No orders match “$_q”' : 'No orders here',
              message: _filters > 0 ? 'Try fewer filters.' : null,
              action: _filters > 0 ? 'Clear the filters' : null,
              onAction: () => setState(() => _type = _payment = _method = _from = _to = ''),
            )
          else
            Text('${count(d.total)} order${d.total == 1 ? '' : 's'}', style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
          for (final o in d.rows) OrderCard(o, key: ValueKey(o['id'])),
          ShowMore(query),
        ]),
      ),
    );
  }
}
