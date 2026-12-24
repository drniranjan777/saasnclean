import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'pickup_data.dart';

/// Pickups on or off per store, how far ahead it can be booked, and its partners and charges at a glance.
class StoresTab extends ConsumerWidget {
  const StoresTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final owner = ref.watch(pickupOwnerProvider);
    return AsyncBody(
      value: both(ref.watch(pickupStoresProvider), ref.watch(pickupSettingsProvider)),
      onRefresh: () => reload(ref, [pickupStoresProvider, pickupSettingsProvider]),
      data: (d) => PageList(children: [
        if (!owner) const ReadOnlyNote(),
        Text('Customers are matched to a store by the ${usesAreas ? 'area' : 'pincode'} of their address.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        if (d.$1.list.isEmpty) const EmptyState(icon: Icons.storefront_outlined, title: 'No stores yet'),
        for (final s in d.$1.list) _StoreCard(s, owner: owner, usual: toInt(d.$2.map['maxAdvanceDays'])),
        Text('Slot capacity per store is set on the Time slots tab.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
      ]),
    );
  }
}

class _StoreCard extends ConsumerWidget {
  const _StoreCard(this.s, {required this.owner, required this.usual});
  final Map<String, dynamic> s;
  final bool owner;
  final int usual; // the booking window of stores without their own

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final on = s['pickupEnabled'] == true;
    if (on && !await confirm(context, title: 'Pause pickups at ${s['name']}?', message: "Customers near this store can't book a pickup until you switch it on again. Existing bookings stay.", action: 'Pause')) return;
    if (!context.mounted) return;
    await savePickup(context, ref, on ? 'Pickups paused at ${s['name']}' : '${s['name']} is taking pickups', (api) => api.put('/admin/pickup/locations/${s['id']}', {'pickupEnabled': !on}));
    ref.invalidate(storesProvider);
  }

  Future<void> _window(BuildContext context, WidgetRef ref) async {
    var days = s['maxAdvanceDays'] == null ? '' : '${toInt(s['maxAdvanceDays'])}';
    final saved = await showFormSheet(
      context,
      title: 'Booking window',
      subtitle: str(s['name']),
      problem: () => days.isNotEmpty && (int.parse(days) < 1 || int.parse(days) > 90) ? 'The window must be 1 to 90 days' : null,
      fields: (c, _) => [
        AppField(label: 'Customers can book up to (days ahead)', initial: days, kind: FieldKind.integer, maxLength: 2, autofocus: true, hint: 'Usual ($usual)', helper: 'Leave empty to use the usual $usual days.', onChanged: (v) => days = v),
      ],
      onSave: () async {
        await ref.read(apiProvider).put('/admin/pickup/locations/${s['id']}', {'maxAdvanceDays': int.tryParse(days)});
        return 'Booking window saved';
      },
    );
    if (!saved || !context.mounted) return;
    refreshPickup(ref);
    ref.invalidate(storesProvider);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final on = s['pickupEnabled'] == true;
    final partners = toInt(s['partners']);
    final charges = asMap(s['charges']);
    final charge = toNum(charges['charge']);
    final own = s['maxAdvanceDays'] != null;
    return AppCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          const IconTile(Icons.storefront_rounded),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(s['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text(s['isActive'] == true ? str(s['code']) : '${s['code']} · store inactive',
                  style: context.text.bodySmall?.copyWith(color: s['isActive'] == true ? AppColors.muted : AppColors.red)),
            ]),
          ),
        ]),
        const SizedBox(height: 8),
        SwitchRow(title: on ? 'Taking pickups' : 'Pickups paused', value: on, onChanged: owner ? (_) => _toggle(context, ref) : null),
        const Divider(height: 14),
        _row(context, Icons.date_range_rounded, 'Booking window', '${own ? s['maxAdvanceDays'] : usual} days${own ? '' : ' (usual)'}', owner ? () => _window(context, ref) : null),
        _row(context, Icons.two_wheeler_rounded, 'Active partners', '$partners', () => context.push(Routes.partners)),
        _row(context, Icons.currency_rupee_rounded, 'Pickup & delivery',
            charge > 0 ? '${rupees(charge)} below ${rupees(charges['freeAbove'])} · ${charges['scope'] == 'store' ? 'store rule' : 'default rule'}' : 'Free', null),
        if (partners == 0 && on)
          const Padding(padding: EdgeInsets.only(top: 8), child: Banner2('No active pickup partners: bookings will wait until one is added.')),
      ]),
    );
  }

  Widget _row(BuildContext context, IconData icon, String label, String value, VoidCallback? onTap) => InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 46),
          child: Row(children: [
            Icon(icon, size: 18, color: AppColors.muted),
            const SizedBox(width: 10),
            Expanded(child: Text(label, style: context.text.bodyMedium?.copyWith(color: AppColors.muted))),
            const SizedBox(width: 8),
            Flexible(child: Text(value, textAlign: TextAlign.right, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
            if (onTap != null) const Icon(Icons.chevron_right_rounded, size: 20, color: AppColors.faint),
          ]),
        ),
      );
}
