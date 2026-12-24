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
import '../shared/status.dart';
import 'count_form.dart';
import 'receiving_count.dart';
import 'receiving_screen.dart';

final receivingSheetProvider =
    FutureProvider.autoDispose.family<Map<String, dynamic>, String>((ref, id) async => (await ref.watch(apiProvider).get('/admin/receiving/$id')).map);

/// Count one order's clothes against the pickup, or see how the count went.
class ReceivingSheetScreen extends ConsumerWidget {
  const ReceivingSheetScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sheet = ref.watch(receivingSheetProvider(id));
    final data = sheet.value;
    final booking = asMap(data?['booking']);
    Future<void> reload() {
      ref.invalidate(receivingQueueProvider);
      return ref.refresh(receivingSheetProvider(id).future);
    }

    // The count form has its own page, with the count and the button in a bar at the bottom
    if (data != null && !isCounted(booking) && receivable.contains(booking['status'])) {
      return CountForm(key: ValueKey(id), data: data, header: _Header(data), onSaved: reload);
    }
    return Scaffold(
      appBar: AppBar(title: Text(data == null ? 'Receiving' : 'Order #${booking['orderNumber']}')),
      body: AsyncBody(value: sheet, onRefresh: reload, data: (d) => PageList(children: [_Header(d), ..._result(context, ref, d, reload)])),
    );
  }

  List<Widget> _result(BuildContext context, WidgetRef ref, Map<String, dynamic> d, Future<void> Function() reload) {
    final role = ref.watch(roleProvider);
    final booking = asMap(d['booking']);
    final items = asList(d['items']);
    final history = asList(d['history']);
    final counted = isCounted(booking);
    final last = history.where((h) => h['type'] == 'received').lastOrNull;
    final reasons = {
      for (final l in asList(asMap(last?['details'])['lines']))
        if (toInt(l['difference']) != 0) str(l['name']): str(l['reason']),
    };

    Future<void> approve() async {
      final note = await askText(context,
          title: 'Approve the difference', message: 'The bill can be finalized after this.', label: 'Note (optional)', action: 'Approve', min: 0, max: 500);
      if (note == null) return;
      try {
        final res = await ref.read(apiProvider).post('/admin/receiving/$id/approve', {'note': note});
        if (context.mounted) toast(context, res.message);
        await reload();
      } catch (e) {
        if (context.mounted) toastError(context, e);
      }
    }

    return [
      if (!counted) Banner2("This order is ${humanize(booking['status']).toLowerCase()}, so it can't be counted in any more.", tone: Tone.slate),
      if (booking['verificationStatus'] == 'discrepancy') ...[
        Banner2(
            'The pieces received differ from the pickup.${d['requireApproval'] == true ? ' The branch manager or the owner must approve before the bill is finalized.' : ''}',
            icon: Icons.difference_outlined),
        if (can(role, Cap.receivingApprove)) FilledButton(onPressed: approve, child: const Text('Approve difference')),
      ],
      SectionCard(title: counted ? 'What was counted' : 'Clothes on the order', icon: Icons.checkroom_rounded, children: [
        for (final i in items) _ResultLine(i, counted: counted, reason: reasons[str(i['name'])] ?? ''),
        const Divider(height: 20),
        KeyValue('Expected', plural(items.fold(0, (n, i) => n + toInt(i['expected'])), 'piece')),
        if (counted) KeyValue('Received', plural(items.fold(0, (n, i) => n + toInt(i['receivedQuantity'])), 'piece'), bold: true),
      ]),
      if (counted)
        FilledButton.icon(
          onPressed: () => context.push(Routes.garments(id)),
          icon: const Icon(Icons.sell_outlined, size: 19),
          label: Text(can(role, Cap.billing) ? 'Garments & billing' : 'Garments & tags'),
        ),
      if (history.isNotEmpty)
        SectionCard(title: 'History', icon: Icons.history_rounded, children: [
          for (final h in history)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(h['type'] == 'received' ? 'Received ${plural(toInt(h['itemCount']), 'piece')}' : 'Difference approved',
                    style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                if (str(h['reason']).isNotEmpty) Text(str(h['reason']), style: context.text.bodySmall),
                if (str(h['note']).isNotEmpty) Text('“${h['note']}”', style: context.text.bodySmall),
                Text([formatDateTime(h['created_at'] ?? h['createdAt']), if (str(asMap(h['actor'])['name']).isNotEmpty) str(asMap(h['actor'])['name'])].join(' · '),
                    style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              ]),
            ),
        ]),
    ];
  }
}

/// Whose clothes, from where, and what the partner said at the pickup.
class _Header extends StatelessWidget {
  const _Header(this.d);
  final Map<String, dynamic> d;

  @override
  Widget build(BuildContext context) {
    final b = asMap(d['booking']);
    final report = asMap(d['pickupReport']);
    final check = str(b['verificationStatus']);
    final name = str(b['customerName']).isEmpty ? 'Customer' : str(b['customerName']);
    final store = str(asMap(b['location'])['name']);
    final notes = {str(b['notes']).trim(), str(b['customerNote']).trim()}..remove('');
    final photo = mediaUrl(report['photoUrl']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AppCard(
        child: Row(children: [
          Avatar(name),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text([b['orderType'] == 'offline' ? 'Store order' : 'App order', store.isEmpty ? 'No store' : store].join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              const SizedBox(height: 6),
              Wrap(spacing: 6, runSpacing: 6, children: [
                StatusPill(b['status']),
                if (check.isNotEmpty) Pill(checkLabel(check), tone: check == 'discrepancy' ? Tone.amber : Tone.green),
              ]),
            ]),
          ),
          if (mobileDigits(b['customerPhone']).isNotEmpty)
            IconButton.filledTonal(tooltip: 'Call $name', onPressed: () => callPhone(context, b['customerPhone']), icon: const Icon(Icons.call_rounded, size: 20)),
        ]),
      ),
      if (report.isNotEmpty) ...[
        const SizedBox(height: 10),
        Banner2(
          [
            'Partner counted ${report['count'] == null ? 'no number' : plural(toInt(report['count']), 'piece')} at pickup${str(report['by']).isEmpty ? '' : ' (${report['by']})'}.',
            if (report['edited'] == true) 'Changed by the partner before handing over.',
            if (str(report['note']).isNotEmpty) '“${report['note']}”',
          ].join('\n'),
          tone: Tone.blue,
          icon: Icons.local_shipping_outlined,
          action: photo == null ? null : 'See the photo',
          onAction: photo == null ? null : () => openLink(context, photo),
        ),
      ],
      if (notes.isNotEmpty) ...[const SizedBox(height: 10), Banner2(notes.join('\n'), icon: Icons.sticky_note_2_outlined)],
    ]);
  }
}

class _ResultLine extends StatelessWidget {
  const _ResultLine(this.i, {required this.counted, required this.reason});
  final Map<String, dynamic> i;
  final bool counted;
  final String reason;

  @override
  Widget build(BuildContext context) {
    final expected = toInt(i['expected']);
    final got = toInt(i['receivedQuantity']);
    final differs = counted && got != expected;
    final details = [
      if (differs && reason.isNotEmpty) reason,
      if (str(i['receiveCondition']).isNotEmpty) humanize(i['receiveCondition']),
      if (str(i['receiveNote']).isNotEmpty) str(i['receiveNote']),
      if (str(i['itemNote']).isNotEmpty) str(i['itemNote']),
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(str(i['name']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            if (details.isNotEmpty) Text(details.join(' · '), style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ),
        const SizedBox(width: 10),
        Pill(counted ? '$got of $expected' : '$expected', tone: differs ? Tone.amber : counted ? Tone.green : Tone.slate),
      ]),
    );
  }
}
