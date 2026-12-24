import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';
import '../shared/status.dart';

(String, Tone) invoiceState(String state) => switch (state) {
      'paid' || 'overpaid' => ('Paid', Tone.green),
      'partially_paid' => ('Part paid', Tone.amber),
      'refunded' => ('Refunded', Tone.slate),
      'cancelled' => ('Cancelled', Tone.red),
      'order_cancelled' => ('Order cancelled', Tone.red),
      _ => ('Unpaid', Tone.orange),
    };

class InvoiceCard extends ConsumerWidget {
  const InvoiceCard(this.i, {super.key, required this.showStore});
  final Map<String, dynamic> i;
  final bool showStore;

  Future<void> _open(BuildContext context, WidgetRef ref, {required bool print}) async {
    try {
      final res = await ref.read(apiProvider).post('/admin/invoices/${i['id']}/link', {'print': print});
      if (context.mounted) await openLink(context, str(res.map['url']));
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  /// Cancelled invoices stay on record. [reissue]: a corrected one with a new number takes its place.
  Future<void> _cancel(BuildContext context, WidgetRef ref, {required bool reissue}) async {
    final reason = await askText(
      context,
      title: reissue ? 'Cancel and re-issue ${i['invoiceNumber']}' : 'Cancel ${i['invoiceNumber']}',
      message: reissue ? 'This invoice is cancelled and a corrected one is issued with a new number.' : "This invoice is cancelled and nothing replaces it. This can't be undone.",
      hint: 'At least 5 characters',
      action: reissue ? 'Cancel and re-issue' : 'Cancel invoice',
      min: 5,
      danger: true,
    );
    if (reason == null) return;
    try {
      final res = await ref.read(apiProvider).post('/admin/invoices/${i['id']}/cancel', {'reason': reason, 'reissue': reissue});
      ref.invalidate(pagedProvider);
      if (context.mounted) toast(context, res.message);
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final state = str(i['state']);
    final (label, tone) = invoiceState(state);
    final cancelled = state == 'cancelled';
    final struck = cancelled ? TextDecoration.lineThrough : null;
    // An order moved to another store after it was invoiced: this store's manager can't open it any more
    final moved = role != 'admin' && i['orderLocationId'] != i['locationId'];
    final movedTo = str(i['orderStoreName']);
    final phone = str(i['customerPhone']);
    final more = [
      if (state == 'partially_paid') '${rupees(i['balanceDue'])} to pay',
      if (cancelled) str(i['replacedBy']).isEmpty ? 'Not replaced' : 'Replaced by ${i['replacedBy']}',
      if (cancelled && str(i['cancelReason']).isNotEmpty) '“${i['cancelReason']}”',
    ].join(' · ');
    final slim = OutlinedButton.styleFrom(minimumSize: const Size(0, 44), padding: const EdgeInsets.symmetric(horizontal: 10));
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
      onTap: () => _open(context, ref, print: false),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(i['invoiceNumber']),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, decoration: struck)),
              Text('${formatDate(i['issuedAt'])} · ${i['orderType'] == 'offline' ? 'Offline' : 'Online'}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          const SizedBox(width: 10),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(rupees(i['total']), style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: cancelled ? AppColors.muted : AppColors.navy, decoration: struck)),
            if (toNum(i['taxTotal']) > 0) Text('${storeTax.name} ${rupees(i['taxTotal'])}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ]),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(
            child: Text(str(i['customerName']).isEmpty ? 'Walk-in customer' : str(i['customerName']),
                maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
          ),
          const SizedBox(width: 8),
          Flexible(child: Align(alignment: Alignment.centerRight, heightFactor: 1, child: Pill(label, tone: tone))),
        ]),
        if (phone.isNotEmpty) IconLine(Icons.call_outlined, formatPhone(phone)),
        if (showStore && str(i['storeName']).isNotEmpty) IconLine(Icons.storefront_outlined, str(i['storeName'])),
        if (more.isNotEmpty) IconLine(Icons.info_outline_rounded, more, lines: 3),
        if (moved) IconLine(Icons.swap_horiz_rounded, 'Order #${i['orderNumber']} moved${movedTo.isEmpty ? '' : ' to $movedTo'}', lines: 2),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(style: slim, onPressed: () => _open(context, ref, print: false), icon: const Icon(Icons.visibility_outlined, size: 18), label: const Text('View')),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: OutlinedButton.icon(style: slim, onPressed: () => _open(context, ref, print: true), icon: const Icon(Icons.print_outlined, size: 18), label: const Text('Print')),
          ),
          PopupMenuButton<VoidCallback>(
            tooltip: 'More for ${i['invoiceNumber']}',
            icon: const Icon(Icons.more_vert_rounded, color: AppColors.slate),
            onSelected: (f) => f(),
            itemBuilder: (_) => [
              if (!moved) PopupMenuItem(value: () => context.push(Routes.order(str(i['bookingId']))), child: Text('Open order #${i['orderNumber']}')),
              if (phone.isNotEmpty) PopupMenuItem(value: () => callPhone(context, phone), child: const Text('Call customer')),
              // An order moved away is corrected by the store that has it now
              if (i['status'] == 'issued' && !moved && can(role, Cap.billing))
                PopupMenuItem(value: () => _cancel(context, ref, reissue: true), child: const Text('Cancel and re-issue')),
              if (i['status'] == 'issued' && role == 'admin')
                PopupMenuItem(value: () => _cancel(context, ref, reissue: false), child: const Text('Cancel only', style: TextStyle(color: AppColors.red))),
            ],
          ),
        ]),
      ]),
    );
  }
}
