import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/status.dart';
import 'pickup_data.dart';
import 'pickup_rules.dart';

/// Pickup & delivery charges: the default rule, and store rules that replace it at one store.
class ChargesTab extends ConsumerWidget {
  const ChargesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final owner = ref.watch(pickupOwnerProvider);
    return AsyncBody(
      value: ref.watch(chargeRulesProvider),
      onRefresh: () => reload(ref, [chargeRulesProvider]),
      data: (d) {
        final rules = asList(d.map['rules']), applying = asList(d.map['applying']);
        return PageList(children: [
          if (!owner) const ReadOnlyNote(),
          Text('Smaller orders pay for pickup and delivery; larger ones get it free. Members with free delivery never pay it.',
              style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          if (rules.isEmpty) EmptyState(icon: Icons.currency_rupee_rounded, title: 'No rules', message: 'Free from ${currencySymbol}250, otherwise ${currencySymbol}50, applies until you add one.'),
          for (final r in rules) _RuleCard(r, owner: owner),
          if (owner) FilledButton.icon(onPressed: () => _editRule(context, ref), icon: const Icon(Icons.add_rounded, size: 20), label: const Text('Add charge rule')),
          SectionCard(title: 'Applying today', subtitle: "What each store's customers pay, with examples.", icon: Icons.today_rounded, children: [
            if (applying.isEmpty) Text('No active stores.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
            for (final a in applying) _Example(a),
          ]),
          Text('App orders are charged when placed; bulk pickups when they are billed after pickup.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ]);
      },
    );
  }
}

class _RuleCard extends ConsumerWidget {
  const _RuleCard(this.r, {required this.owner});
  final Map<String, dynamic> r;
  final bool owner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = str(r['name']);
    final store = str(asMap(r['location'])['name']);
    final on = r['isActive'] == true;
    final from = str(r['effectiveFrom']), to = str(r['effectiveTo']);
    final min = toInt(r['minItemsFree']);
    return AppCard(
      padding: EdgeInsets.fromLTRB(14, 12, owner ? 4 : 14, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text(store.isEmpty ? 'Default for stores without their own rule' : store, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          Pill(on ? 'Active' : 'Off', tone: on ? Tone.green : Tone.slate),
          if (owner)
            EditMenu(
              name: name,
              onEdit: () => _editRule(context, ref, r),
              onDelete: () async {
                if (!await confirm(context, title: 'Delete the rule “$name”?', action: 'Delete', danger: true)) return;
                if (context.mounted) await savePickup(context, ref, 'Rule deleted', (api) => api.delete('/admin/pickup/delivery-charges/${r['id']}'));
              },
            ),
        ]),
        const SizedBox(height: 8),
        KeyValue('Free from', '${rupees(r['freeAbove'])}${min > 0 ? ' and $min+ pieces' : ''}'),
        KeyValue('Otherwise', rupees(toNum(r['deliveryCharge']) + toNum(r['pickupCharge'])), bold: true),
        Text('${rupees(r['deliveryCharge'])} delivery + ${rupees(r['pickupCharge'])} pickup', textAlign: TextAlign.right, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        if (from.isNotEmpty || to.isNotEmpty)
          IconLine(Icons.date_range_rounded, '${from.isEmpty ? 'Any time' : formatDate(from)} – ${to.isEmpty ? 'no end date' : formatDate(to)}', lines: 2),
      ]),
    );
  }
}

class _Example extends StatelessWidget {
  const _Example(this.a);
  final Map<String, dynamic> a;

  @override
  Widget build(BuildContext context) {
    final rule = asMap(a['rule']);
    final free = toNum(rule['freeAbove']);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(str(a['name']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
        Text('${rule['name']} (${rule['scope'] == 'store' ? 'store rule' : 'default'})', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        for (final (amount, pieces) in [(math.max(0.0, free - 50), 12), (free, math.max(toInt(rule['minItemsFree']), 12))])
          () {
            final c = chargeFor(rule, amount, pieces);
            return KeyValue('${rupees(amount)}, $pieces pieces', c > 0 ? '+${rupees(c)}' : 'Free', color: c > 0 ? AppColors.amber : AppColors.green);
          }(),
      ]),
    );
  }
}

Future<void> _editRule(BuildContext context, WidgetRef ref, [Map<String, dynamic>? r]) async {
  // "250.00" → "250"
  String amount(String key, String fresh) => r == null ? fresh : toNum(r[key]).toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '');
  var name = str(r?['name']);
  var store = str(r?['locationId']);
  var free = amount('freeAbove', '250'), delivery = amount('deliveryCharge', '50'), pickup = amount('pickupCharge', '0');
  var min = r?['minItemsFree'] == null ? '' : '${toInt(r!['minItemsFree'])}';
  var from = str(r?['effectiveFrom']), to = str(r?['effectiveTo']);
  var active = r == null || r['isActive'] == true;
  final stores = storeNames(ref);

  final saved = await showFormSheet(
    context,
    title: r == null ? 'Add charge rule' : 'Edit charge rule',
    action: 'Save rule',
    problem: () {
      if (name.trim().isEmpty) return 'Give the rule a name';
      if ([free, delivery, pickup].any((v) => double.tryParse(v) == null || toNum(v) > 100000)) return 'Amounts must be from ${currencySymbol}0 to ${currencySymbol}1,00,000';
      if (from.isNotEmpty && to.isNotEmpty && to.compareTo(from) < 0) return 'The end date must be after the start date';
      return null;
    },
    fields: (c, set) => [
      AppField(label: 'Name *', initial: name, maxLength: 80, hint: 'e.g. Festive season', onChanged: (v) => name = v),
      AppDropdown<String>(label: 'Applies to', value: store, options: {'': 'Default (stores without a rule)', ...stores}, onChanged: (v) => set(() => store = v ?? '')),
      AppField(label: 'Free pickup & delivery from', initial: free, prefix: currencyPrefix, kind: FieldKind.number, onChanged: (v) => set(() => free = v)),
      AppField(label: '…and at least this many pieces (optional)', initial: min, hint: 'No minimum', kind: FieldKind.integer, maxLength: 4, onChanged: (v) => set(() => min = v)),
      FieldRow([
        AppField(label: 'Delivery charge', initial: delivery, prefix: currencyPrefix, kind: FieldKind.number, onChanged: (v) => set(() => delivery = v)),
        AppField(label: 'Pickup charge', initial: pickup, prefix: currencyPrefix, kind: FieldKind.number, onChanged: (v) => set(() => pickup = v)),
      ]),
      FieldRow([
        DateField(label: 'From', value: from, clearable: true, hint: 'Already on', onChanged: (v) => set(() => from = v)),
        DateField(label: 'Until', value: to, min: from, clearable: true, hint: 'No end', onChanged: (v) => set(() => to = v)),
      ]),
      SwitchRow(title: 'Active', subtitle: "Two active rules for the same store can't overlap in dates.", value: active, onChanged: (v) => set(() => active = v)),
      Banner2(
          'Orders below ${rupees(free)}${min.isEmpty || min == '0' ? '' : ' or with fewer than $min pieces'} pay ${rupees(toNum(delivery) + toNum(pickup))}. Larger orders are picked up and delivered free.',
          tone: Tone.blue),
    ],
    onSave: () async {
      final body = {
        'name': name.trim(),
        'locationId': store.isEmpty ? null : store,
        'freeAbove': toNum(free),
        'minItemsFree': int.tryParse(min),
        'deliveryCharge': toNum(delivery),
        'pickupCharge': toNum(pickup),
        'effectiveFrom': from.isEmpty ? null : from,
        'effectiveTo': to.isEmpty ? null : to,
        'isActive': active,
      };
      final api = ref.read(apiProvider);
      r == null ? await api.post('/admin/pickup/delivery-charges', body) : await api.put('/admin/pickup/delivery-charges/${r['id']}', body);
      return 'Charge rule saved';
    },
  );
  if (saved && context.mounted) refreshPickup(ref);
}
