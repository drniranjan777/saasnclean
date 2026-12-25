import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/store_scope.dart';
import '../../core/session/subscription.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../catalogue/price_list_page.dart';
import 'location_forms.dart';
import 'slots_page.dart';

/// The stores: address, figures, managers, own prices and pickup slots. Uses the same list as the store switcher, so
/// a change shows there too.
class LocationsScreen extends ConsumerWidget {
  const LocationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final limit = ref.watch(subscriptionProvider)?.storeLimit;
    final full = limit != null && limit.used >= limit.allowed;
    return Scaffold(
        appBar: AppBar(title: const Text('Stores')),
        floatingActionButton: full ? null : FloatingActionButton.extended(
          heroTag: 'add-store',
          onPressed: () => editStore(context, ref),
          icon: const Icon(Icons.add_business_rounded),
          label: const Text('Add store'),
        ),
        body: AsyncBody(
          value: ref.watch(storesProvider),
          onRefresh: () => ref.refresh(storesProvider.future),
          skeleton: const SkeletonList(count: 3, height: 260),
          data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), gap: 14, children: [
            if (list.isEmpty) const EmptyState(icon: Icons.storefront_outlined, title: 'No stores yet', message: 'Add your first store to start taking orders.'),
            if (limit != null)
              Banner2('${limit.used} of ${plural(limit.allowed, 'store')} in your plan ${limit.used == 1 ? 'is' : 'are'} open.${full ? ' Contact NClean to add more.' : ''}', tone: full ? Tone.amber : Tone.blue, icon: Icons.storefront_rounded),
            for (final l in list) _StoreCard(store: l, stores: list),
          ]),
        ),
      );
  }
}

class _StoreCard extends ConsumerWidget {
  const _StoreCard({required this.store, required this.stores});
  final Map<String, dynamic> store;
  final List<Map<String, dynamic>> stores;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.text;
    final l = store;
    final on = l['isActive'] == true;
    final counts = asMap(l['counts']);
    final address = (usesAreas ? [l['addressLine'], l['pincode'], l['city']] : [l['addressLine'], l['city'], l['state'], l['pincode']]).map(str).where((x) => x.isNotEmpty).join(', ');
    final next = '${l['invoicePrefix']}-${'${toInt(l['invoiceCounter']) + 1}'.padLeft(5, '0')}';
    final managers = asList(l['managers']);

    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconTile(Icons.storefront_rounded, tone: on ? Tone.blue : Tone.slate, size: 48),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(l['name']), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              const SizedBox(height: 4),
              Wrap(spacing: 6, runSpacing: 4, children: [Pill(str(l['code'])), Pill(on ? 'Active' : 'Inactive', tone: on ? Tone.green : Tone.red, dot: true)]),
            ]),
          ),
          PopupMenuButton<String>(
            tooltip: 'Options for ${l['name']}',
            icon: const Icon(Icons.more_vert_rounded, color: AppColors.muted),
            onSelected: (v) => v == 'edit' ? editStore(context, ref, l) : _toggle(context, ref),
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'edit', child: Text('Edit store')),
              PopupMenuItem(value: 'toggle', child: Text(on ? 'Deactivate store' : 'Activate store', style: TextStyle(color: on ? AppColors.red : AppColors.green))),
            ],
          ),
        ]),
        const SizedBox(height: 12),
        _line(context, Icons.location_on_outlined, address.isEmpty ? 'No address yet' : address, faint: address.isEmpty),
        if (str(l['phone']).isEmpty)
          _line(context, Icons.phone_outlined, 'No phone yet', faint: true)
        else
          _line(context, Icons.phone_outlined, formatPhone(l['phone']), onTap: mobileDigits(l['phone']).isEmpty ? null : () => callPhone(context, l['phone'])),
        if (str(l['email']).isNotEmpty) _line(context, Icons.mail_outline_rounded, str(l['email'])),
        if (str(l['gstin']).isNotEmpty) _line(context, Icons.account_balance_outlined, '${storeTax.id} ${l['gstin']}'),
        _line(context, Icons.receipt_outlined, 'Next invoice $next'),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            for (final (label, key) in [('Orders', 'orders'), (usesAreas ? 'Areas' : 'Pincodes', 'pincodes'), ('Partners', 'drivers'), ('Staff', 'staff')])
              Expanded(
                child: Column(children: [
                  Text(count(counts[key]), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                  FittedBox(fit: BoxFit.scaleDown, child: Text(label, style: t.bodySmall?.copyWith(color: AppColors.muted))),
                ]),
              ),
          ]),
        ),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: _action(Icons.currency_rupee_rounded, 'Prices', () => _prices(context, ref))),
          const SizedBox(width: 10),
          Expanded(child: _action(Icons.schedule_rounded, 'Pickup slots', () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SlotsPage(store: l))))),
        ]),
        const SizedBox(height: 12),
        const Divider(),
        Row(children: [
          Expanded(child: Text('Branch managers', style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy))),
          TextButton(onPressed: () => context.push(Routes.team), child: const Text('All staff')),
        ]),
        if (managers.isEmpty) Text('None yet. You can still run this store yourself.', style: t.bodySmall?.copyWith(color: AppColors.muted)),
        for (final m in managers) _manager(context, ref, m),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => editManager(context, ref, storeId: str(l['id']), stores: stores),
            icon: const Icon(Icons.person_add_alt_1_rounded, size: 19),
            label: const Text('Add manager'),
          ),
        ),
      ]),
    );
  }

  Widget _action(IconData icon, String label, VoidCallback onTap) => OutlinedButton(
        onPressed: onTap,
        style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8)),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(icon, size: 18), const SizedBox(width: 6), Flexible(child: Text(label, overflow: TextOverflow.ellipsis))]),
      );

  Widget _line(BuildContext context, IconData icon, String text, {bool faint = false, VoidCallback? onTap}) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(vertical: onTap == null ? 4 : 12),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, size: 18, color: AppColors.muted),
            const SizedBox(width: 9),
            Expanded(
              child: Text(text,
                  style: context.text.bodyMedium?.copyWith(color: onTap != null ? AppColors.blue : (faint ? AppColors.muted : AppColors.slate), fontWeight: onTap == null ? null : FontWeight.w700)),
            ),
          ]),
        ),
      );

  Widget _manager(BuildContext context, WidgetRef ref, Map<String, dynamic> m) {
    final t = context.text;
    final on = m['isActive'] == true;
    return InkWell(
      onTap: () => editManager(context, ref, storeId: str(store['id']), stores: stores, manager: m),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Avatar(str(m['name']), size: 40),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(m['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(on ? str(m['email']) : 'Can\'t sign in', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: on ? AppColors.muted : AppColors.red)),
            ]),
          ),
          PopupMenuButton<String>(
            tooltip: 'Options for ${m['name']}',
            icon: const Icon(Icons.more_horiz_rounded, color: AppColors.muted),
            onSelected: (v) => switch (v) {
              'edit' => editManager(context, ref, storeId: str(store['id']), stores: stores, manager: m),
              'call' => callPhone(context, m['phone']),
              _ => _put(context, ref, '/admin/managers/${m['id']}', {'isActive': !on}, on ? '${m['name']} can\'t sign in any more' : '${m['name']} can sign in again'),
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'edit', child: Text('Edit')),
              if (mobileDigits(m['phone']).isNotEmpty) const PopupMenuItem(value: 'call', child: Text('Call')),
              PopupMenuItem(value: 'toggle', child: Text(on ? 'Deactivate' : 'Activate', style: TextStyle(color: on ? AppColors.red : AppColors.green))),
            ],
          ),
        ]),
      ),
    );
  }

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final on = store['isActive'] == true;
    if (on &&
        !await confirm(context,
            title: 'Deactivate ${store['name']}?', message: 'Its staff can\'t sign in and it stops taking new orders until you activate it again.', action: 'Deactivate', danger: true)) {
      return;
    }
    if (context.mounted) await _put(context, ref, '/admin/locations/${store['id']}', {'isActive': !on}, on ? 'Store deactivated' : 'Store activated');
  }

  Future<void> _put(BuildContext context, WidgetRef ref, String path, Map<String, dynamic> body, String done) async {
    try {
      await ref.read(apiProvider).put(path, body);
      if (!context.mounted) return;
      toast(context, done);
      ref.invalidate(storesProvider);
      unawaited(ref.read(subscriptionProvider.notifier).load());
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  void _prices(BuildContext context, WidgetRef ref) {
    final api = ref.read(apiProvider);
    final path = '/admin/locations/${store['id']}/prices';
    Navigator.of(context).push(MaterialPageRoute<bool>(
      builder: (_) => PriceListPage(
        title: 'Prices at ${store['name']}',
        help: 'Leave a price blank to use the catalogue price. Switch off items this store doesn\'t offer.',
        load: () async => asList((await api.get(path)).map['items']),
        save: (prices) async {
          await api.put(path, {'prices': prices});
          return 'Saved ${plural(prices.length, 'price')} for ${store['name']}';
        },
      ),
    ));
  }
}
