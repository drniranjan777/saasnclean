import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';
import 'business_widgets.dart';

final plansProvider = FutureProvider.autoDispose((ref) async => asList((await ref.watch(apiProvider).get('/subscriptions/plans')).map['plans']));

/// Membership plans customers can take.
class SubscriptionsScreen extends ConsumerWidget {
  const SubscriptionsScreen({super.key});

  Future<void> _edit(BuildContext context, WidgetRef ref, [Map<String, dynamic>? plan]) async {
    String orBlank(Object? v) => toNum(v) == 0 ? '' : trimNum(v);
    var name = str(plan?['name']);
    var price = trimNum(plan?['price']);
    var type = str(plan?['durationType']).isEmpty ? 'month' : str(plan?['durationType']);
    var days = type == 'days' ? orBlank(plan?['duration']) : '30';
    var discount = orBlank(plan?['discountPercent']);
    var trial = orBlank(plan?['trialDays']);
    var free = plan?['freeDelivery'] == true;
    var description = str(plan?['description']);
    final api = ref.read(apiProvider);
    final saved = await showFormSheet(
      context,
      title: plan == null ? 'New plan' : 'Edit plan',
      action: plan == null ? 'Add plan' : 'Save changes',
      problem: () => planProblem(name: name, price: price, durationType: type, days: days, discount: discount),
      fields: (c, set) => [
        AppField(label: 'Plan name', hint: 'Basic', initial: name, maxLength: 255, onChanged: (v) => name = v),
        AppField(label: 'Price', prefix: currencyPrefix, hint: '250', initial: price, kind: FieldKind.number, onChanged: (v) => price = v),
        Labeled('Renews', Segmented(value: type, options: const {'month': 'Monthly', 'year': 'Yearly', 'days': 'Custom days'}, onChanged: (v) => set(() => type = v))),
        if (type == 'days') AppField(key: const ValueKey('days'), label: 'Number of days', initial: days, kind: FieldKind.integer, maxLength: 4, onChanged: (v) => days = v),
        FieldRow(key: const ValueKey('extras'), [
          AppField(label: 'Discount %', hint: '0', initial: discount, kind: FieldKind.number, onChanged: (v) => discount = v),
          AppField(label: 'Free trial days', hint: '0 = none', initial: trial, kind: FieldKind.integer, maxLength: 3, onChanged: (v) => trial = v),
        ]),
        SwitchRow(title: 'Free delivery', subtitle: 'No delivery charge on orders', value: free, onChanged: (v) => set(() => free = v)),
        AppField(key: const ValueKey('about'), label: 'Description', initial: description, maxLines: 3, onChanged: (v) => description = v),
      ],
      onSave: () async {
        final body = {
          'name': name.trim(),
          'price': toNum(price),
          'description': description.trim(),
          'durationType': type,
          if (type == 'days') 'duration': int.parse(days),
          'freeDelivery': free,
          'discountPercent': toNum(discount),
          'trialDays': toInt(trial),
        };
        plan == null ? await api.post('/admin/plans', body) : await api.put('/admin/plans/${plan['id']}', body);
        return plan == null ? 'Plan added' : 'Plan updated';
      },
    );
    if (saved && context.mounted) ref.invalidate(plansProvider);
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, Map<String, dynamic> plan) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete ${str(plan['name'])}?',
      message: "Customers won't be able to choose this plan any more.",
      done: 'Plan deleted',
      run: () => ref.read(apiProvider).delete('/admin/plans/${plan['id']}'),
    );
    if (gone && context.mounted) ref.invalidate(plansProvider);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Subscription plans')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-plan',
          onPressed: () => _edit(context, ref),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add plan'),
        ),
        body: AsyncBody(
          value: ref.watch(plansProvider),
          onRefresh: () => ref.refresh(plansProvider.future),
          skeleton: const SkeletonList(count: 4, height: 170),
          data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), children: [
            if (list.isEmpty) const EmptyState(icon: Icons.workspace_premium_outlined, title: 'No plans yet', message: 'Reward regular customers with a discount or free delivery.'),
            for (final p in list) _PlanCard(p, onEdit: () => _edit(context, ref, p), onDelete: () => _delete(context, ref, p)),
          ]),
        ),
      );
}

class _PlanCard extends StatelessWidget {
  const _PlanCard(this.plan, {required this.onEdit, required this.onDelete});
  final Map<String, dynamic> plan;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final about = str(plan['description']);
    final features = [for (final f in plan['features'] is List ? plan['features'] as List : const []) str(f)];
    final discount = toNum(plan['discountPercent']);
    final trial = toInt(plan['trialDays']);
    return AppCard(
      onTap: onEdit,
      padding: const EdgeInsets.fromLTRB(16, 10, 4, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const IconTile(Icons.workspace_premium_rounded, tone: Tone.violet, size: 38),
          const SizedBox(width: 11),
          Expanded(
            child: Text(str(plan['name']),
                maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
          ),
          EditMenu(onEdit: onEdit, onDelete: onDelete),
        ]),
        const SizedBox(height: 6),
        Text.rich(TextSpan(children: [
          TextSpan(text: rupees(plan['price']), style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.blue)),
          TextSpan(text: ' ${planPeriod(plan)}', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
        ])),
        if (discount > 0 || trial > 0 || plan['freeDelivery'] == true)
          Padding(
            padding: const EdgeInsets.only(top: 10, right: 12),
            child: Wrap(spacing: 8, runSpacing: 8, children: [
              if (plan['freeDelivery'] == true) const Pill('Free delivery', tone: Tone.green, icon: Icons.local_shipping_outlined),
              if (discount > 0) Pill('${trimNum(discount)}% off', tone: Tone.blue, icon: Icons.percent_rounded),
              if (trial > 0) Pill('${plural(trial, 'day')} free trial', tone: Tone.amber, icon: Icons.timelapse_rounded),
            ]),
          ),
        if (about.isNotEmpty)
          Padding(padding: const EdgeInsets.only(top: 10, right: 12), child: Text(about, style: context.text.bodySmall?.copyWith(color: AppColors.muted, height: 1.4))),
        for (final f in features)
          Padding(
            padding: const EdgeInsets.only(top: 7, right: 12),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.check_circle_rounded, size: 17, color: AppColors.green),
              const SizedBox(width: 8),
              Expanded(child: Text(f, style: context.text.bodySmall?.copyWith(color: AppColors.text, fontWeight: FontWeight.w600))),
            ]),
          ),
      ]),
    );
  }
}
