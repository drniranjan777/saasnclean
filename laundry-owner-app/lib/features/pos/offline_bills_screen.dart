import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/connection.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'bill_controller.dart';
import 'offline_bills.dart';
import 'pos_sheets.dart';

/// Bills made without internet: what waits, what needs a look, and which orders the others became.
class OfflineBillsScreen extends ConsumerStatefulWidget {
  const OfflineBillsScreen({super.key});

  @override
  ConsumerState<OfflineBillsScreen> createState() => _OfflineBillsScreenState();
}

class _OfflineBillsScreenState extends ConsumerState<OfflineBillsScreen> {
  bool _busy = false;
  OfflineBills get _bills => ref.read(offlineBillsProvider.notifier);

  Future<void> _do(Future<void> Function() step) async {
    if (_busy) return;
    setState(() => _busy = true);
    await tryPos(context, step);
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _open(OfflineBill b) => _do(() async {
        await ref.read(billProvider.notifier).reopen(b);
        if (mounted) context.push(Routes.pos);
      });

  Future<void> _delete(OfflineBill b) async {
    final ok = await confirm(context,
        title: 'Delete ${b.title}?', message: '${_who(b)}, ${rupees(fromPaise(b.total), exact: true)}. It has not become an order, and it cannot be brought back.', action: 'Delete', danger: true);
    if (ok && mounted) await _do(() => _bills.remove(b.id));
  }

  static String _who(OfflineBill b) => str(b.order['customerName']);

  Widget _card(OfflineBill b, {bool own = true}) {
    final t = context.text;
    final sent = b.state == OfflineState.sent;
    final o = asMap(b.result['booking']);
    final (label, tone) = switch (b.state) {
      OfflineState.waiting => ('Waiting to send', Tone.amber),
      OfflineState.refused => ('Needs a look', Tone.red),
      OfflineState.open => ('Open on New bill', Tone.blue),
      OfflineState.sent => ('Sent', Tone.green),
    };
    return AppCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(sent ? 'Order #${o['orderNumber']}' : b.title, style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text(_who(b), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
              Text([if (sent) b.title, plural(b.count, 'garment'), timeAgo(b.madeAt)].join(' · '), style: t.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(rupees(sent ? o['total'] : fromPaise(b.total)), style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            const SizedBox(height: 4),
            Pill(label, tone: tone),
          ]),
        ]),
        if (b.problem.isNotEmpty) ...[const SizedBox(height: 10), Banner2(b.problem, tone: b.state == OfflineState.waiting ? Tone.amber : Tone.red)],
        if (sent && b.note.isNotEmpty) ...[const SizedBox(height: 10), Banner2(b.note)],
        if (own && sent && str(o['id']).isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: OutlinedButton.icon(onPressed: () => context.push(Routes.order(str(o['id']))), icon: const Icon(Icons.open_in_new_rounded, size: 19), label: const Text('View order')),
          ),
        if (own && (b.state == OfflineState.waiting || b.state == OfflineState.refused))
          Wrap(alignment: WrapAlignment.end, spacing: 4, children: [
            if (b.state == OfflineState.refused) TextButton(onPressed: _busy ? null : () => _do(() => _bills.retry(b.id)), child: const Text('Try again')),
            TextButton(onPressed: _busy ? null : () => _open(b), child: const Text('Open and change')),
            TextButton(style: TextButton.styleFrom(foregroundColor: AppColors.red), onPressed: _busy ? null : () => _delete(b), child: const Text('Delete')),
          ]),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(sessionProvider);
    final all = ref.watch(offlineBillsProvider);
    final offline = ref.watch(connectionProvider.select((c) => c.offline));
    List<OfflineBill> own(bool Function(OfflineState) f) => [for (final b in all) if (f(b.state) && _bills.mine(b)) b];
    final open = own((s) => s != OfflineState.sent), sent = own((s) => s == OfflineState.sent).reversed.toList();
    final others = [for (final b in all) if (b.state != OfflineState.sent && !_bills.mine(b)) b];
    final waiting = open.any((b) => b.state == OfflineState.waiting);
    return Scaffold(
      appBar: AppBar(title: const Text('Offline Bills')),
      body: PageList(children: [
        if (open.isEmpty && sent.isEmpty && others.isEmpty)
          const EmptyState(icon: Icons.cloud_done_rounded, title: 'Nothing is waiting', message: 'Bills you save without internet show here until they are sent.'),
        if (waiting)
          Banner2(
            offline ? "The server can't be reached. These bills are safe on this phone and are sent by themselves when the internet is back." : 'These bills are being sent.',
            tone: offline ? Tone.amber : Tone.blue,
            icon: offline ? Icons.cloud_off_rounded : Icons.cloud_upload_rounded,
            action: _busy ? null : 'Send now',
            onAction: () => _do(() async {
              await _bills.send();
              if (mounted && ref.read(connectionProvider).offline) toast(this.context, "Can't reach the server yet.", error: true);
            }),
          ),
        for (final b in open) _card(b),
        if (others.isNotEmpty) ...[
          const SectionTitle('Of other people'),
          Text('They are sent when that person signs in on this phone.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          for (final b in others) ...[
            Text('${b.userName} · ${b.company}', style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            _card(b, own: false),
          ],
        ],
        if (sent.isNotEmpty) ...[
          SectionTitle('Sent', action: 'Clear', onAction: _bills.clearSent),
          for (final b in sent) _card(b),
        ],
      ]),
    );
  }
}

/// Under every page: no internet, or bills of this phone that aren't orders yet. Nothing when all is well.
class OfflineStrip extends ConsumerWidget {
  const OfflineStrip({super.key, required this.child, required this.onOpen});
  final Widget child;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final signedIn = ref.watch(sessionProvider.select((s) => s.signedIn));
    final offline = ref.watch(connectionProvider.select((c) => c.offline));
    final n = ref.watch(offlineCountsProvider);
    final bills = can(ref.watch(roleProvider), Cap.ordersCreate);
    final text = [
      if (offline) 'Offline: showing saved data.',
      if (n.refused > 0) '${plural(n.refused, 'bill')} ${n.refused == 1 ? 'needs' : 'need'} a look.',
      if (n.waiting > 0) offline ? '${plural(n.waiting, 'bill')} waiting to send.' : 'Sending ${plural(n.waiting, 'bill')}…',
      if (offline && bills && n.waiting + n.refused == 0) 'You can still make bills.',
    ].join(' ');
    // Always the same tree around the pages: they must not start again when the strip comes and goes
    final show = signedIn && text.isNotEmpty && MediaQuery.viewInsetsOf(context).bottom == 0;
    final media = MediaQuery.of(context);
    return Column(children: [
      Expanded(child: MediaQuery(data: show ? media.removePadding(removeBottom: true) : media, child: child)),
      if (show)
        Material(
          color: n.refused > 0 ? AppColors.red : AppColors.navy,
          child: InkWell(
            onTap: bills ? onOpen : null,
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                child: Row(children: [
                  Icon(offline ? Icons.cloud_off_rounded : (n.refused > 0 ? Icons.error_outline_rounded : Icons.cloud_upload_rounded), size: 18, color: Colors.white),
                  const SizedBox(width: 10),
                  Expanded(child: Text(text, style: context.text.bodySmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w600))),
                  if (bills && n.waiting + n.refused > 0) const Icon(Icons.chevron_right_rounded, size: 20, color: Colors.white),
                ]),
              ),
            ),
          ),
        ),
    ]);
  }
}
