import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/router/routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';
import '../shared/status.dart';
import '../orders/tell_customer.dart';

final customerProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, String>((ref, id) async {
  reloadWhenBack(ref);
  return (await ref.watch(apiProvider).get('/admin/users/$id')).map;
});

/// One customer: contact, figures, latest orders, addresses, and blocking (owner only).
class CustomerScreen extends ConsumerWidget {
  const CustomerScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Customer')),
        body: AsyncBody(
          value: ref.watch(customerProvider(id)),
          onRefresh: () => ref.refresh(customerProvider(id).future),
          data: (d) => PageList(children: _content(context, ref, d)),
        ),
      );

  List<Widget> _content(BuildContext context, WidgetRef ref, Map<String, dynamic> d) {
    final user = asMap(d['user']);
    final stats = asMap(d['stats']);
    final orders = asList(d['recentOrders']);
    final addresses = asList(d['addresses']);
    final active = user['isActive'] == true;
    final name = str(user['name']).isEmpty ? 'this customer' : str(user['name']);

    Future<void> toggleBlock() async {
      if (active && !await confirm(context, title: 'Block $name?', message: "They can't sign in or place orders in the app until you unblock them.", action: 'Block', danger: true)) return;
      try {
        final res = await ref.read(apiProvider).patch('/admin/users/$id/block');
        ref.invalidate(customerProvider(id));
        ref.invalidate(pagedProvider);
        if (context.mounted) toast(context, res.message);
      } catch (e) {
        if (context.mounted) toastError(context, e);
      }
    }

    return [
      _Hero(user, memberUntil: str(asMap(d['subscription'])['endDate'])),
      TileGrid(minWidth: 140, children: [
        StatTile(label: 'Orders', value: count(stats['ordersCount']), icon: Icons.receipt_long_rounded),
        StatTile(label: 'Spent', value: rupees(stats['totalSpent']), icon: Icons.currency_rupee_rounded, tone: Tone.orange),
        StatTile(label: 'Wallet', value: rupees(stats['walletBalance']), icon: Icons.account_balance_wallet_outlined, tone: Tone.green),
        StatTile(label: 'Reviews', value: count(stats['reviewsCount']), icon: Icons.star_outline_rounded, tone: Tone.violet),
      ]),
      const SectionTitle('Recent orders'),
      if (orders.isEmpty) const Banner2('No orders yet.', tone: Tone.slate),
      for (final o in orders)
        AppCard(
          onTap: () => context.push(Routes.order(str(o['id']))),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('#${o['orderNumber']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                if (validDay(o['pickupDate']).isNotEmpty) Text('Pickup ${formatDate(o['pickupDate'])}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                const SizedBox(height: 6),
                StatusPill(o['status']),
              ]),
            ),
            const SizedBox(width: 10),
            Text(rupees(o['total']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
          ]),
        ),
      if (addresses.isNotEmpty)
        SectionCard(title: 'Addresses (${addresses.length})', icon: Icons.location_on_outlined, children: [
          for (final a in addresses)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(str(a['fullName']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                    Text([str(a['addressLine']), (usesAreas ? '${str(a['pincode'])} ${str(a['city'])}' : '${str(a['city'])} ${str(a['pincode'])}').trim()].where((x) => x.isNotEmpty).join(', '),
                        style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                  ]),
                ),
                if (a['isDefault'] == true) const Pill('Default', tone: Tone.orange),
              ]),
            ),
        ]),
      Text('Last sign-in: ${user['lastLoginAt'] == null ? 'never' : formatDateTime(user['lastLoginAt'])}',
          textAlign: TextAlign.center, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
      if (user['role'] != 'admin')
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: active ? AppColors.red : AppColors.green,
            side: BorderSide(color: active ? const Color(0xFFF2C4C7) : const Color(0xFFB5DECD)),
          ),
          onPressed: toggleBlock,
          icon: Icon(active ? Icons.block_rounded : Icons.check_circle_outline_rounded, size: 19),
          label: Text(active ? 'Block customer' : 'Unblock customer'),
        ),
    ];
  }
}

class _Hero extends StatelessWidget {
  const _Hero(this.user, {required this.memberUntil});
  final Map<String, dynamic> user;
  final String memberUntil;

  @override
  Widget build(BuildContext context) {
    final white = context.text.bodyMedium?.copyWith(color: Colors.white);
    final phone = mobileDigits(user['phone']);
    final button = FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AppColors.blue, minimumSize: const Size(64, 44));
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(gradient: AppColors.heroGradient, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Avatar(str(user['name']), size: 56),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(user['name']).isEmpty ? 'No name yet' : str(user['name']), style: context.text.titleMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              Text(formatPhone(user['phone']), style: white),
              Text(str(user['email']).isEmpty ? 'No email' : str(user['email']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: Colors.white)),
            ]),
          ),
        ]),
        const SizedBox(height: 12),
        Wrap(spacing: 6, runSpacing: 6, children: [
          user['isActive'] == true ? const Pill('Active', tone: Tone.green) : const Pill('Blocked', tone: Tone.red, icon: Icons.block_rounded),
          Pill(roleLabel(str(user['role']))),
          if (user['isVerified'] == true) const Pill('Verified', tone: Tone.blue, icon: Icons.verified_rounded),
          if (memberUntil.isNotEmpty) Pill('Member until ${formatDate(memberUntil)}', tone: Tone.orange, icon: Icons.workspace_premium_rounded),
        ]),
        if (phone.isNotEmpty) ...[
          const SizedBox(height: 14),
          Row(children: [
            Expanded(child: FilledButton.icon(style: button, onPressed: () => callPhone(context, phone), icon: const Icon(Icons.call_rounded, size: 18), label: const Text('Call'))),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton.icon(
                  style: button, onPressed: () => openLink(context, 'https://wa.me/${waNumber(phone)}'), icon: const WhatsAppIcon(size: 19), label: const FittedBox(child: Text('WhatsApp'))),
            ),
          ]),
        ],
      ]),
    );
  }
}
