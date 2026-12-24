import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

final _missingProvider = FutureProvider.autoDispose((ref) async {
  ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/invoices/missing')).map;
});

/// Orders without an issued invoice (older ones, or ones that failed) and what stops each.
class MissingInvoices extends ConsumerStatefulWidget {
  const MissingInvoices({super.key});

  @override
  ConsumerState<MissingInvoices> createState() => _MissingInvoicesState();
}

class _MissingInvoicesState extends ConsumerState<MissingInvoices> {
  static const _first = 5;
  String? _busy; // order id, or 'all'
  bool _all = false;

  Future<void> _generate(Map<String, dynamic> o) async {
    setState(() => _busy = str(o['id']));
    try {
      final res = await ref.read(apiProvider).post('/admin/bookings/${o['id']}/invoice');
      if (mounted) toast(context, res.message);
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    _done();
  }

  Future<void> _generateAll(int ready) async {
    if (!await confirm(context, title: 'Generate ${plural(ready, 'invoice')}?', message: 'For every order here that is ready.', action: 'Generate') || !mounted) return;
    setState(() => _busy = 'all');
    try {
      final res = await ref.read(apiProvider).post('/admin/invoices/backfill', <String, dynamic>{});
      final failed = asList(res.map['results']).where((r) => str(r['error']).isNotEmpty).toList();
      if (mounted) {
        toast(context, failed.isEmpty ? res.message : '${res.message}. ${failed.length} failed: ${failed.take(3).map((f) => '#${f['orderNumber']} ${f['error']}').join('; ')}',
            error: failed.isNotEmpty);
      }
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    _done();
  }

  void _done() {
    if (!mounted) return;
    setState(() => _busy = null);
    ref.invalidate(_missingProvider);
  }

  @override
  Widget build(BuildContext context) {
    final value = ref.watch(_missingProvider);
    final t = context.text;
    return SectionCard(
      title: 'Orders without an invoice',
      icon: Icons.receipt_long_outlined,
      children: value.when(
        skipLoadingOnRefresh: true,
        loading: () => [const Padding(padding: EdgeInsets.all(14), child: Center(child: CircularProgressIndicator()))],
        error: (e, _) => [Banner2(ApiException.from(e).message, tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(_missingProvider))],
        data: (d) {
          final orders = asList(d['orders']);
          final ready = toInt(d['ready']);
          if (orders.isEmpty) return [Text('Every order that should have an invoice has one.', style: t.bodyMedium?.copyWith(color: AppColors.green, fontWeight: FontWeight.w600))];
          return [
            if (ready > 0 && can(ref.watch(roleProvider), Cap.settings)) ...[
              BusyButton(label: 'Generate $ready ready', busy: _busy == 'all', onPressed: _busy == null ? () => _generateAll(ready) : null),
              const SizedBox(height: 8),
            ],
            for (final o in _all ? orders : orders.take(_first)) ...[const Divider(), _row(context, o)],
            if (orders.length > _first) TextButton(onPressed: () => setState(() => _all = !_all), child: Text(_all ? 'Show less' : 'Show all ${orders.length}')),
          ];
        },
      ),
    );
  }

  Widget _row(BuildContext context, Map<String, dynamic> o) {
    final t = context.text;
    final blocker = str(o['blocker']);
    final id = str(o['id']);
    return InkWell(
      onTap: () => context.push(Routes.garments(id)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 9),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('#${o['orderNumber']}', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.blue)),
              Text([if (str(o['customerName']).isNotEmpty) str(o['customerName']), humanize(o['orderSource'] ?? o['orderType']), rupees(o['total'])].join(' · '),
                  style: t.bodySmall?.copyWith(color: AppColors.muted)),
              if (blocker.isNotEmpty) Text(blocker, style: t.bodySmall?.copyWith(color: AppColors.amber, fontWeight: FontWeight.w600)),
            ]),
          ),
          const SizedBox(width: 8),
          if (blocker.isEmpty)
            TextButton(onPressed: _busy == null ? () => _generate(o) : null, child: Text(_busy == id ? 'Working…' : 'Generate'))
          else
            const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
        ]),
      ),
    );
  }
}
