import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'catalogue_data.dart';
import 'price_list_page.dart';

const _icons = <String, (IconData, Tone)>{
  'washing': (Icons.local_laundry_service_outlined, Tone.blue),
  'wash_fold': (Icons.layers_outlined, Tone.sky),
  'dry_clean': (Icons.dry_cleaning_outlined, Tone.violet),
  'iron': (Icons.iron_outlined, Tone.orange),
};

/// Services (Wash & Iron, Dry Cleaning…): what garments can be booked for, and their prices.
class ServicesScreen extends ConsumerWidget {
  const ServicesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Services')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-service',
          onPressed: () => _edit(context, ref),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add service'),
        ),
        body: AsyncBody(
          value: ref.watch(servicesProvider),
          onRefresh: () => ref.refresh(servicesProvider.future),
          data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), children: [
            Text('Pickup partners choose from these when they record garments, and each garment is priced by its service.',
                style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            if (list.isEmpty) const EmptyState(icon: Icons.local_laundry_service_outlined, title: 'No services yet'),
            for (final s in list) _card(context, ref, s),
          ]),
        ),
      );

  Widget _card(BuildContext context, WidgetRef ref, Map<String, dynamic> s) {
    final t = context.text;
    final on = s['isActive'] == true, usual = s['isDefault'] == true;
    final (icon, tone) = _icons[s['icon']] ?? (Icons.local_laundry_service_outlined, Tone.green);
    final priced = toInt(s['pricedItems']);
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 4, 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconTile(icon, tone: on ? tone : Tone.slate, size: 48),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Wrap(spacing: 7, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text(str(s['name']), style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, fontSize: 16, color: on ? AppColors.navy : AppColors.muted)),
                if (usual) const Pill('Default', tone: Tone.blue, icon: Icons.star_rounded),
                if (!on) const Pill('Off'),
              ]),
              const SizedBox(height: 2),
              Text([str(s['description']), str(s['code'])].where((x) => x.isNotEmpty).join(' · '), style: t.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          PopupMenuButton<String>(
            tooltip: 'Options for ${s['name']}',
            icon: const Icon(Icons.more_vert_rounded, color: AppColors.muted),
            onSelected: (v) => switch (v) {
              'edit' => _edit(context, ref, s),
              'default' => _send(context, ref, () => ref.read(apiProvider).put('/admin/services/${s['id']}', {'isDefault': true}), '${s['name']} is now the default service'),
              _ => _delete(context, ref, s),
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'edit', child: Text('Edit')),
              if (!usual && on) const PopupMenuItem(value: 'default', child: Text('Make default')),
              if (!usual) const PopupMenuItem(value: 'delete', child: Text('Delete', style: TextStyle(color: AppColors.red))),
            ],
          ),
        ]),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.only(right: 10),
          child: OutlinedButton.icon(
            onPressed: () => _prices(context, ref, s),
            icon: const Icon(Icons.currency_rupee_rounded, size: 18),
            label: Text(priced == 0 ? 'Set prices' : 'Prices · ${plural(priced, 'item')} set', overflow: TextOverflow.ellipsis),
          ),
        ),
      ]),
    );
  }

  Future<void> _prices(BuildContext context, WidgetRef ref, Map<String, dynamic> s) async {
    final api = ref.read(apiProvider);
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => PriceListPage(
        title: '${s['name']} prices',
        help: 'Leave a price blank to use the store or catalogue price. An item without one can\'t be billed until its price is set. Switch off items this service doesn\'t offer.',
        load: () async => asList((await api.get('/admin/services/${s['id']}/prices')).map['items']),
        save: (prices) async => (await api.put('/admin/services/${s['id']}/prices', {'prices': prices})).message,
      ),
    ));
    if (saved == true && context.mounted) ref.invalidate(servicesProvider);
  }

  /// [done] null: say what the server says
  Future<void> _send(BuildContext context, WidgetRef ref, Future<ApiResult> Function() call, [String? done]) async {
    try {
      final res = await call();
      if (!context.mounted) return;
      toast(context, done ?? res.message);
      ref.invalidate(servicesProvider);
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, Map<String, dynamic> s) async {
    final ok = await confirm(context, title: 'Delete ${s['name']}?', message: 'If orders use it, it is turned off instead.', action: 'Delete', danger: true);
    if (ok && context.mounted) await _send(context, ref, () => ref.read(apiProvider).delete('/admin/services/${s['id']}'));
  }

  Future<void> _edit(BuildContext context, WidgetRef ref, [Map<String, dynamic>? s]) async {
    var name = str(s?['name']), code = str(s?['code']), about = str(s?['description']);
    var order = '${toInt(s?['sortOrder'])}';
    var on = s?['isActive'] != false;
    final usual = s?['isDefault'] == true;
    final ok = await showFormSheet(
      context,
      title: s == null ? 'Add service' : 'Edit service',
      fields: (_, set) => [
        AppField(label: 'Name', hint: 'e.g. Dry Cleaning', initial: name, maxLength: 80, autofocus: s == null, onChanged: (v) => name = v),
        AppField(label: 'Description', hint: 'Optional', initial: about, maxLength: 300, onChanged: (v) => about = v),
        FieldRow([
          AppField(label: 'Short code', hint: 'DRY_CLEAN', initial: code, caps: true, maxLength: 30, helper: 'Blank: made from the name', onChanged: (v) => code = v.toUpperCase()),
          AppField(label: 'Place in the list', kind: FieldKind.integer, maxLength: 4, initial: order, helper: '1 comes first', onChanged: (v) => order = v),
        ]),
        SwitchRow(title: 'On', subtitle: usual ? 'The default service is always on' : 'Off: it can\'t be chosen for new garments', value: on, onChanged: usual ? null : (v) => set(() => on = v)),
      ],
      problem: () => name.trim().length < 2 ? 'Enter the service name' : null,
      onSave: () async {
        final body = {'name': name.trim(), 'code': code.trim(), 'description': about.trim(), 'sortOrder': toInt(order), 'isActive': on};
        final api = ref.read(apiProvider);
        return (await (s == null ? api.post('/admin/services', body) : api.put('/admin/services/${s['id']}', body))).message;
      },
    );
    if (ok && context.mounted) ref.invalidate(servicesProvider);
  }
}
