import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../data/driver_order.dart';
import '../data/orders_repository.dart';
import '../data/partner_billing.dart';
import 'contact_actions.dart';
import 'order_actions_panel.dart';

/// Everything about one task, with the buttons for what to do next (picked up, delivered, couldn't do it).
class OrderDetailScreen extends ConsumerWidget {
  const OrderDetailScreen({super.key, required this.orderId});

  final String orderId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final order = ref.watch(orderByIdProvider(orderId));
    return Scaffold(
      appBar: AppBar(title: Text(order.value?.orderNumber ?? 'Order')),
      bottomNavigationBar: order.value == null ? null : OrderActionsPanel(order: order.value!),
      body: order.when(
        data: (o) => o == null
            ? const Center(child: Text('This order is no longer assigned to you.'))
            : RefreshIndicator(onRefresh: () => ref.refresh(orderByIdProvider(orderId).future), child: _Detail(order: o)),
        loading: () => const Center(child: CircularProgressIndicator(color: AppColors.secondary)),
        error: (e, _) => Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text('$e', textAlign: TextAlign.center),
            TextButton(onPressed: () => ref.invalidate(orderByIdProvider(orderId)), child: const Text('Try again')),
          ]),
        ),
      ),
    );
  }
}

class _Detail extends StatelessWidget {
  const _Detail({required this.order});

  final DriverOrder order;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final address = order.address;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: AppColors.secondary, borderRadius: BorderRadius.circular(16)),
          child: Row(children: [
            const Icon(Icons.flag_outlined, color: Colors.white),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(order.stage == OrderStage.done || order.stage == OrderStage.cancelled ? order.stage.label : 'Next: ${order.stage.label}', style: text.titleMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                Text('Status: ${order.statusLabel}', style: text.bodySmall?.copyWith(color: Colors.white70)),
              ]),
            ),
            if (order.cashToCollect > 0)
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text('Collect', style: text.bodySmall?.copyWith(color: Colors.white70)),
                Text(rupees(order.cashToCollect), style: text.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              ]),
          ]),
        ),
        if (order.failedAttempts > 0)
          Container(
            margin: const EdgeInsets.only(top: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFFFFF1F1), borderRadius: BorderRadius.circular(12)),
            child: Row(children: [
              const Icon(Icons.history, color: AppColors.error),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  '${order.failedAttempts} failed attempt${order.failedAttempts == 1 ? '' : 's'}${order.lastFailureReason == null ? '' : ' · last: ${order.lastFailureReason}'}',
                  style: text.bodyMedium,
                ),
              ),
            ]),
          ),
        const SizedBox(height: 16),
        _Section(
          title: 'Customer',
          children: [
            _Line(icon: Icons.person_outline, text: order.customerName ?? '—'),
            if (order.customerPhone != null) _Line(icon: Icons.phone_outlined, text: '+91 ${order.customerPhone}'),
            if (address != null) ...[
              _Line(icon: Icons.location_on_outlined, text: [if ((address.label ?? '').isNotEmpty) address.label, address.oneLine].join(' · ')),
            ],
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: order.customerPhone == null ? null : () => callNumber(context, order.customerPhone!),
                  icon: const Icon(Icons.call_outlined),
                  label: const Text('Call customer'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: AppColors.secondary),
                  onPressed: address == null ? null : () => navigateTo(context, address: address),
                  icon: const Icon(Icons.navigation_outlined),
                  label: const Text('Navigate'),
                ),
              ),
            ]),
          ],
        ),
        _Section(
          title: 'Pickup',
          children: [
            _Line(icon: Icons.event_outlined, text: order.pickupDate ?? '—'),
            _Line(icon: Icons.schedule, text: order.slot ?? '—'),
            if (order.isBulkPickup) const _Line(icon: Icons.local_laundry_service_outlined, text: 'Bulk pickup (Schedule Pickup)'),
            // The store sets the price after counting the clothes; until then the booking amount is only an estimate
            _Line(
              icon: Icons.payments_outlined,
              text: order.priceFinal && !order.awaitingBill
                  ? '${order.paymentLabel} · ${rupees(order.total)}'
                  : '${order.paymentLabel} · price set by the store after counting',
            ),
            if ((order.customerNote ?? '').isNotEmpty) _Line(icon: Icons.sticky_note_2_outlined, text: order.customerNote!),
          ],
        ),
        _Section(
          title: order.pickupRecorded || (order.isBulkPickup && order.items.isEmpty && order.pickupCount > 0)
              ? 'Collected (${order.pickupCount})'
              : order.isBulkPickup && order.items.isEmpty
                  ? 'Items'
                  : 'Items (${order.itemCount})',
          children: [
            if (order.isBulkPickup && order.items.isEmpty)
              Text(
                  order.pickupCount > 0
                      ? '${order.pickupCount} piece${order.pickupCount == 1 ? '' : 's'} counted at pickup. The store counts again and bills the order.'
                      : 'Bulk pickup: count every piece when you collect it. The store counts again and bills the order.',
                  style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
            for (final i in order.items)
              if (!order.pickupRecorded || i.quantity > 0 || (i.pickupQuantity ?? 0) > 0) _ItemLine(item: i, afterPickup: order.pickupRecorded),
          ],
        ),
        if (order.priceFinal && const [OrderStage.atStore, OrderStage.delivery, OrderStage.done].contains(order.stage)) _BillSection(order: order),
        if (order.store != null)
          _Section(
            title: 'Store',
            children: [
              _Line(icon: Icons.store_outlined, text: order.store!.name),
              if ((order.store!.address ?? '').isNotEmpty) _Line(icon: Icons.location_on_outlined, text: order.store!.address!),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: order.store!.phone == null ? null : () => callNumber(context, order.store!.phone!),
                    icon: const Icon(Icons.call_outlined),
                    label: const Text('Call store'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: (order.store!.address ?? '').isEmpty ? null : () => navigateTo(context, fallbackText: order.store!.address),
                    icon: const Icon(Icons.navigation_outlined),
                    label: const Text('To store'),
                  ),
                ),
              ]),
            ],
          ),
      ],
    );
  }
}

/// One garment line. After pickup it shows the count collected, and how that compares with the order.
class _ItemLine extends StatelessWidget {
  const _ItemLine({required this.item, required this.afterPickup});

  final OrderItem item;
  final bool afterPickup;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final count = afterPickup ? (item.pickupQuantity ?? 0) : item.quantity;
    final String? compare = !afterPickup
        ? null
        : item.quantity == 0
            ? 'Added at pickup'
            : count == 0
                ? 'Not collected · ordered ${item.quantity}'
                : count != item.quantity
                    ? 'Ordered ${item.quantity}'
                    : null;
    final muted = afterPickup && count == 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(
          width: 36,
          child: Text('$count×', style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: muted ? AppColors.textMuted : null)),
        ),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item.name, style: text.bodyLarge?.copyWith(color: muted ? AppColors.textMuted : null)),
            if (compare != null) Text(compare, style: text.bodySmall?.copyWith(color: const Color(0xFF92400E))),
            if (item.options.isNotEmpty) Text(item.options, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
            if ((item.note ?? '').isNotEmpty) Text(item.note!, style: text.bodySmall?.copyWith(color: AppColors.textMuted, fontStyle: FontStyle.italic)),
          ]),
        ),
      ]),
    );
  }
}

/// The store's bill once the clothes are counted: invoice, paid, balance, and the invoice to show the customer.
class _BillSection extends ConsumerWidget {
  const _BillSection({required this.order});

  final DriverOrder order;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(orderSummaryProvider(order.id));
    final s = summary.value;
    if (s == null) return const SizedBox.shrink();
    return _Section(
      title: 'Bill & payment',
      children: [
        _Line(icon: Icons.receipt_long_outlined, text: s.hasInvoice ? 'Invoice ${s.invoiceNumber}' : 'Invoice not issued yet'),
        _Line(icon: Icons.checkroom_outlined, text: '${s.totalGarments} garment${s.totalGarments == 1 ? '' : 's'}'),
        _Line(
          icon: Icons.payments_outlined,
          text: 'Total ${rupees(s.total)} · Paid ${rupees(s.amountPaid)} · ${s.balanceDue > 0 ? 'Balance ${rupees(s.balanceDue)}' : s.paymentStateLabel}',
        ),
        if (s.hasInvoice) ...[
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () => openInvoice(context, ref, order.id),
            icon: const Icon(Icons.receipt_long_outlined),
            label: const Text('View / share invoice'),
          ),
        ],
      ],
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(border: Border.all(color: AppColors.border), borderRadius: BorderRadius.circular(16)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        ...children,
      ]),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 18, color: AppColors.textMuted),
        const SizedBox(width: 8),
        Expanded(child: Text(text, style: Theme.of(context).textTheme.bodyMedium)),
      ]),
    );
  }
}
