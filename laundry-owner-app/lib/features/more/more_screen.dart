import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/config/env.dart';
import '../../core/router/routes.dart';
import '../../core/session/company.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';
import '../alerts/new_orders.dart';
import '../pos/bill_controller.dart';
import '../pos/offline_bills.dart';
import '../pos/pos_sheets.dart';
import '../shell/store_switch.dart';

typedef _Entry = (String, IconData, String, Cap);

const _groups = <(String, Tone, List<_Entry>)>[
  ('Daily work', Tone.blue, [
    ('Receiving', Icons.inventory_2_rounded, Routes.receiving, Cap.receiving),
    ('Schedule pickup', Icons.local_shipping_rounded, Routes.schedulePickup, Cap.schedulePickup),
    ('Order history', Icons.history_rounded, Routes.history, Cap.ordersView),
    ('Find a garment', Icons.qr_code_scanner_rounded, Routes.tagLookup, Cap.ordersView),
    ('Invoices', Icons.receipt_long_rounded, Routes.invoices, Cap.invoicesView),
    ('Reports', Icons.insights_rounded, Routes.reports, Cap.reports),
  ]),
  ('Prices & services', Tone.orange, [
    ('Items', Icons.checkroom_rounded, Routes.items, Cap.catalogue),
    ('Categories', Icons.category_rounded, Routes.categories, Cap.catalogue),
    ('Services', Icons.local_laundry_service_rounded, Routes.services, Cap.catalogue),
  ]),
  ('People & places', Tone.violet, [
    ('Delivery partners', Icons.delivery_dining_rounded, Routes.partners, Cap.partnersView),
    ('Team', Icons.badge_rounded, Routes.team, Cap.team),
    ('Stores', Icons.storefront_rounded, Routes.locations, Cap.business),
    ('Pincodes', Icons.location_on_rounded, Routes.pincodes, Cap.business),
  ]),
  ('Offers & wallet', Tone.green, [
    ('Promo codes', Icons.local_offer_rounded, Routes.promoCodes, Cap.business),
    ('Subscriptions', Icons.workspace_premium_rounded, Routes.subscriptions, Cap.business),
    ('Wallet credits', Icons.account_balance_wallet_rounded, Routes.walletCredits, Cap.business),
    ('Wallet packages', Icons.card_giftcard_rounded, Routes.walletPackages, Cap.business),
  ]),
  ('Settings', Tone.slate, [
    ('Invoice & tags', Icons.print_rounded, Routes.invoiceSettings, Cap.invoiceSettings),
    ('GST', Icons.percent_rounded, Routes.gst, Cap.settings),
    ('Online payments', Icons.credit_card_rounded, Routes.payments, Cap.settings),
    ('Your subscription', Icons.workspace_premium_rounded, Routes.subscription, Cap.settings),
    ('App pages & FAQ', Icons.article_rounded, Routes.content, Cap.settings),
  ]),
];

/// Everything else, by what it is for; each person sees only what they may open.
class MoreScreen extends ConsumerWidget {
  const MoreScreen({super.key});

  /// A bill still on screen goes on hold while there is a session to do it with
  Future<void> _signOut(BuildContext context, WidgetRef ref) async {
    final open = ref.read(billProvider);
    final bill = !open.isEmpty && !open.closed;
    if (!await confirm(context, title: 'Sign out?', message: bill ? 'The bill you are making is put on hold.' : 'You need your password to sign in again.', action: 'Sign out')) return;
    if (bill && context.mounted) {
      final held = await tryPos(context, () => ref.read(billProvider.notifier).hold());
      if (!held && (!context.mounted || !await confirm(context, title: 'Sign out anyway?', message: 'The bill could not be put on hold. The last changes may be lost.', action: 'Sign out', danger: true))) return;
    }
    final n = ref.read(offlineCountsProvider);
    if (n.waiting + n.refused > 0 && (!context.mounted || !await confirm(context,
        title: '${plural(n.waiting + n.refused, 'bill')} not sent yet', message: 'They stay on this phone, but become orders only after you sign in here again with the same account.', action: 'Sign out', danger: true))) {
      return;
    }
    await ref.read(sessionProvider.notifier).signOut();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(sessionProvider).user;
    final role = user?.role;
    final t = context.text;
    final switches = ref.watch(canSwitchStoreProvider);
    final offline = [for (final b in ref.watch(offlineBillsProvider)) if (b.state != OfflineState.sent) b];
    return Scaffold(
      appBar: AppBar(titleSpacing: 16, title: const Text('More')),
      body: PageList(padding: const EdgeInsets.fromLTRB(16, 8, 16, 100), children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(gradient: AppColors.heroGradient, borderRadius: BorderRadius.circular(20)),
          child: Column(children: [
            Row(children: [
              Container(padding: const EdgeInsets.all(2.5), decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle), child: Avatar(user?.name ?? '', size: 50)),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(user?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.titleMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                  Text(user?.email ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: Colors.white.withValues(alpha: .9))),
                  const SizedBox(height: 7),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
                child: Text(roleLabel(role), style: t.labelSmall?.copyWith(color: AppColors.blueDark, fontWeight: FontWeight.w800)),
              ),
                ]),
              ),
            ]),
            const SizedBox(height: 14),
            Material(
              color: Colors.white.withValues(alpha: .15),
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: switches ? () => pickStore(context) : null,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  child: Row(children: [
                    const Icon(Icons.storefront_rounded, color: Colors.white, size: 20),
                    const SizedBox(width: 10),
                    Expanded(child: Text(ref.watch(storeNameProvider), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodyMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w700))),
                    if (switches) Text('Change', style: t.labelLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                  ]),
                ),
              ),
            ),
          ]),
        ),
        for (final (title, tone, entries) in _groups)
          if (entries.where((e) => can(role, e.$4)).toList() case final mine when mine.isNotEmpty) ...[
            SectionTitle(title),
            TileGrid(minWidth: 100, gap: 10, children: [
              for (final (label, icon, route, _) in mine)
                AppCard(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 14),
                  onTap: () => route == Routes.receiving ? context.go(route) : context.push(route),
                  child: Column(children: [
                    IconTile(icon, tone: tone, size: 44),
                    const SizedBox(height: 8),
                    Text(usesAreas && label == 'Pincodes' ? 'Areas' : taxText(label), textAlign: TextAlign.center, maxLines: 2, style: t.labelMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy, height: 1.25)),
                  ]),
                ),
            ]),
          ],
        const SectionTitle('This phone'),
        AppCard(
          child: Column(children: [
            if (can(role, Cap.ordersAccept))
              SwitchRow(
                title: 'New order sound',
                subtitle: 'Rings while the app is open',
                value: ref.watch(newOrdersProvider.select((n) => n.sound)),
                onChanged: (v) => ref.read(newOrdersProvider.notifier).setSound(v),
              ),
            if (can(role, Cap.ordersCreate))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Offline Bills', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                subtitle: Text(offline.isEmpty ? 'Bills made without internet' : '${plural(offline.length, 'bill')} not sent yet', style: t.bodySmall?.copyWith(color: offline.isEmpty ? AppColors.muted : AppColors.red)),
                trailing: const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
                onTap: () => context.push(Routes.offlineBills),
              ),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: AppColors.red, minimumSize: const Size(double.infinity, 48)),
              onPressed: () => _signOut(context, ref),
              icon: const Icon(Icons.logout_rounded, size: 20),
              label: const Text('Sign out'),
            ),
          ]),
        ),
        Center(child: Text('${savedCompany(ref.watch(prefsProvider))?.name ?? Env.appName} · version ${Env.appVersion}', style: t.bodySmall?.copyWith(color: AppColors.muted))),
      ]),
    );
  }
}
