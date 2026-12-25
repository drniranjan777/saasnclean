import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/kit.dart';
import '../shared/garment_picture.dart';
import 'order_data.dart';
import 'order_logic.dart';
import 'order_steps.dart';
import 'tell_customer.dart';

/// Quick call button on a card; nothing without a phone number or for roles that don't talk to customers
class CallButton extends StatelessWidget {
  const CallButton({super.key, required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => IconButton.filledTonal(
        tooltip: 'Call the customer',
        style: IconButton.styleFrom(backgroundColor: AppColors.greenTint, foregroundColor: AppColors.green, minimumSize: const Size(44, 44)),
        onPressed: onTap,
        icon: const Icon(Icons.call_rounded, size: 20),
      );
}

/// An order in a list: who, what, when, how much, and the one next step. Tapping it opens the order.
class OrderCard extends ConsumerWidget {
  const OrderCard(this.o, {super.key, this.showStep = true});
  final Order o;
  final bool showStep;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final store = storeOf(ref, o);
    final allStores = ref.watch(storeScopeProvider) == null;
    final busy = ref.watch(busyOrdersProvider.select((b) => b.contains(o['id'])));
    final t = context.text;
    final status = statusPill(o), pay = paymentPill(o);
    final date = dateLine(o);
    final action = showStep ? mainAction(o, role) : null;
    final area = areaOf(o, store);
    final where = {if (area.isNotEmpty) area, if (allStores && store.isNotEmpty) store}.join(' · ');
    final failed = toInt(o['failedAttempts']);
    final open = !finished.contains(o['status']);
    final phone = mobileDigits(o['customerPhone']).isNotEmpty && can(role, Cap.customersView);
    final services = asList(o['services']);
    final title = serviceTitle(o);

    return AppCard(
      padding: EdgeInsets.zero,
      onTap: () => context.push(Routes.order(str(o['id']))),
      child: IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(width: 4, color: isNew(o) ? AppColors.accent : status.tone.color.withValues(alpha: .55)),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Icon(isOffline(o) ? Icons.storefront_rounded : Icons.phone_iphone_rounded, size: 16, color: AppColors.muted, semanticLabel: isOffline(o) ? 'Store order' : 'App order'),
                  const SizedBox(width: 5),
                  Expanded(
                    child: Text('#${o['orderNumber']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                  ),
                  const SizedBox(width: 6),
                  Pill(status.label, tone: status.tone, dot: true),
                ]),
                const SizedBox(height: 10),
                Row(children: [
                  Avatar(str(o['customerName']), size: 42),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(customerOf(o), maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodyLarge?.copyWith(fontWeight: FontWeight.w700, fontSize: 15)),
                      if (where.isNotEmpty) Text(where, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted)),
                    ]),
                  ),
                  if (phone && o['status'] != 'cancelled')
                    IconButton.filledTonal(
                      tooltip: 'Message the customer on WhatsApp',
                      style: IconButton.styleFrom(backgroundColor: AppColors.greenTint, foregroundColor: const Color(0xFF128C4B), minimumSize: const Size(44, 44)),
                      onPressed: () => runOrderAction(context, ref, o, const OrderAction(Act.whatsapp, '', Icons.chat_rounded)),
                      icon: const WhatsAppIcon(),
                    ),
                  if (phone && open) const SizedBox(width: 6),
                  if (phone && open) CallButton(onTap: () => runOrderAction(context, ref, o, const OrderAction(Act.call, '', Icons.call))),
                ]),
                const SizedBox(height: 10),
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Icon(services.isEmpty ? Icons.checkroom_rounded : serviceIcon(services.first), size: 18, color: AppColors.blue),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text.rich(
                      TextSpan(children: [
                        if (title.isNotEmpty) TextSpan(text: '$title  ', style: const TextStyle(fontWeight: FontWeight.w700)),
                        TextSpan(text: itemsText(o), style: const TextStyle(color: AppColors.muted)),
                      ]),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: t.bodySmall?.copyWith(height: 1.4, fontSize: 12.5),
                    ),
                  ),
                ]),
                if (date != null) ...[
                  const SizedBox(height: 7),
                  Row(children: [
                    Icon(date.icon, size: 18, color: date.overdue ? AppColors.red : AppColors.muted),
                    const SizedBox(width: 7),
                    Expanded(
                      child: Text('${date.text}${date.overdue ? ' · late' : ''}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodySmall?.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600, color: date.overdue ? AppColors.red : (date.missing ? AppColors.muted : AppColors.text))),
                    ),
                  ]),
                ],
                if (o['status'] == 'pickup_scheduled' && str(asMap(o['driver'])['name']).isNotEmpty) ...[
                  const SizedBox(height: 7),
                  Row(children: [
                    const Icon(Icons.two_wheeler_rounded, size: 18, color: AppColors.muted),
                    const SizedBox(width: 7),
                    Expanded(
                      child: Text('Pickup boy: ${asMap(o['driver'])['name']}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600)),
                    ),
                  ]),
                ],
                if (open && (o['verificationStatus'] == 'discrepancy' || failed > 0)) ...[
                  const SizedBox(height: 8),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    if (o['verificationStatus'] == 'discrepancy') const Pill('Count differs', tone: Tone.amber, icon: Icons.rule_rounded),
                    if (failed > 0) Pill(plural(failed, 'failed attempt'), tone: Tone.red, icon: Icons.error_outline_rounded),
                  ]),
                ],
                const Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Divider()),
                Row(children: [
                  Expanded(
                    child: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                      if (!isUnbilled(o)) Text(rupees(o['total']), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 17)),
                      Pill(pay.label, tone: pay.tone, icon: pay.icon),
                    ]),
                  ),
                  if (action != null) ...[
                    const SizedBox(width: 8),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 190),
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(0, 44),
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          backgroundColor: isNew(o) ? AppColors.accent : null,
                        ),
                        onPressed: busy ? null : () => runOrderAction(context, ref, o, action),
                        child: Text(busy ? 'Saving…' : action.label, textAlign: TextAlign.center, maxLines: 2),
                      ),
                    ),
                  ] else if (!open)
                    Text(timeAgo(o['deliveredAt'] ?? o['collectedAt'] ?? o['createdAt'] ?? o['created_at']), style: t.bodySmall?.copyWith(color: AppColors.muted)),
                ]),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}
