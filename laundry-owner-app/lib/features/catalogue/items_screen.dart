import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/weight.dart';
import 'catalogue_data.dart';
import 'cloth_icons.dart';
import 'item_sheet.dart';

/// The catalogue: every item with its price, by category.
class ItemsScreen extends ConsumerStatefulWidget {
  const ItemsScreen({super.key});

  @override
  ConsumerState<ItemsScreen> createState() => _ItemsScreenState();
}

class _ItemsScreenState extends ConsumerState<ItemsScreen> {
  String _q = '', _cat = '', _sub = '';

  Future<void> _refresh() {
    ref.invalidate(categoriesProvider);
    ref.invalidate(servicesProvider);
    return ref.refresh(catalogueProvider.future);
  }

  Future<void> _delete(Map<String, dynamic> i) async {
    if (!await confirm(context, title: 'Delete ${i['name']}?', message: 'Its prices are deleted too. This cannot be undone.', action: 'Delete', danger: true) || !mounted) return;
    try {
      await ref.read(apiProvider).delete('/admin/items/${i['id']}');
      if (!mounted) return;
      toast(context, 'Item deleted');
      ref.invalidate(catalogueProvider);
    } catch (e) {
      if (mounted) toast(context, deleteProblem(e, str(i['name']), 'orders'), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final value = ref.watch(catalogueProvider);
    final categories = value.value?.categories ?? const [];
    return Scaffold(
      appBar: AppBar(title: const Text('Items & prices')),
      floatingActionButton: value.hasValue && categories.isNotEmpty
          ? FloatingActionButton.extended(
              heroTag: 'add-item',
              onPressed: () => showItemSheet(context, ref, categories: categories, categoryId: _cat),
              icon: const Icon(Icons.add_rounded),
              label: const Text('Add item'),
            )
          : null,
      body: AsyncBody(value: value, onRefresh: _refresh, data: _list),
    );
  }

  Widget _list(Catalogue d) {
    final cats = d.categories;
    if (cats.isEmpty) {
      return const PageList(children: [EmptyState(icon: Icons.category_outlined, title: 'Add a category first', message: 'Items live in categories, e.g. Garments or Curtains.')]);
    }
    final cat = cats.where((c) => c['id'] == _cat).firstOrNull;
    final subs = asList(cat?['subCategories']);
    final q = _q.toLowerCase();
    final found = [
      for (final i in d.items)
        if ((cat == null || i['categoryId'] == cat['id']) && (_sub.isEmpty || i['subCategoryId'] == _sub) && '${i['name']} ${str(i['brand'])}'.toLowerCase().contains(q)) i,
    ];
    final services = ref.watch(servicePricesProvider).value ?? const [];

    return PageList(gap: 10, padding: pagePad.copyWith(bottom: 96), children: [
      SearchBox(hint: 'Search by name or brand', initial: _q, onChanged: (v) => setState(() => _q = v)),
      ChipRow<String>(
        value: cat == null ? '' : _cat,
        options: {'': 'All', for (final c in cats) str(c['id']): str(c['name'])},
        onChanged: (v) => setState(() {
          _cat = v;
          _sub = '';
        }),
      ),
      if (subs.isNotEmpty)
        ChipRow<String>(value: _sub, options: {'': 'All ${cat!['name']}', for (final s in subs) str(s['id']): str(s['name'])}, onChanged: (v) => setState(() => _sub = v)),
      if (found.isEmpty)
        EmptyState(icon: Icons.dry_cleaning_outlined, title: 'No items found', message: _q.isEmpty ? 'Add the first item here.' : 'Nothing matches "$_q".'),
      for (final c in cats)
        if (found.any((i) => i['categoryId'] == c['id'])) ...[
          if (cat == null) SectionTitle('${c['name']} (${found.where((i) => i['categoryId'] == c['id']).length})'),
          for (final i in found)
            if (i['categoryId'] == c['id'])
              _ItemCard(
                item: i,
                icon: c['icon'],
                services: services,
                onEdit: () => showItemSheet(context, ref, categories: cats, item: i),
                onDelete: () => _delete(i),
              ),
        ],
    ]);
  }
}

class _ItemCard extends StatelessWidget {
  const _ItemCard({required this.item, required this.icon, required this.services, required this.onEdit, required this.onDelete});
  final Map<String, dynamic> item;
  final Object? icon;
  final List<ServicePrices> services;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    final name = str(item['name']);
    final about = [str(asMap(item['subCategory'])['name']), str(item['brand'])].where((x) => x.isNotEmpty).join(' · ');
    final old = wasPrice(item);
    final off = toInt(item['discountPercent']);
    final own = [
      for (final s in services)
        if (s.byItem[item['id']] case final row? when row['price'] != null && row['isAvailable'] != false) '${s.service['name']} ${rupees(row['price'])}',
    ].join('  ·  ');
    return AppCard(
      padding: const EdgeInsets.fromLTRB(12, 10, 0, 10),
      onTap: onEdit,
      child: Row(children: [
        ClothTile(iconFor(icon: item['icon'], name: name, categoryIcon: icon), image: item['imageUrl'], size: 50),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: t.bodyLarge?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy)),
            if (about.isNotEmpty) Text(about, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted)),
            if (own.isNotEmpty) Text(own, style: t.bodySmall?.copyWith(color: AppColors.slate, fontWeight: FontWeight.w600, height: 1.4)),
            if (off > 0 || item['isAddOn'] == true || item['isLimitedOffer'] == true)
              Padding(
                padding: const EdgeInsets.only(top: 5),
                child: Wrap(spacing: 6, runSpacing: 4, children: [
                  if (off > 0) Pill('$off% off', tone: Tone.green),
                  if (item['isAddOn'] == true) const Pill('Add-on', tone: Tone.violet),
                  if (item['isLimitedOffer'] == true) const Pill('Limited offer', tone: Tone.orange),
                ]),
              ),
          ]),
        ),
        const SizedBox(width: 8),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          if (item['servicePricesOnly'] == true)
            Text(own.isEmpty ? 'Price not set' : 'By service', style: t.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: own.isEmpty ? Tone.amber.color : AppColors.muted))
          else
            Text(priceText(item, item['price']), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
          if (old != null) Text(rupees(old), style: t.bodySmall?.copyWith(color: AppColors.muted, decoration: TextDecoration.lineThrough)),
        ]),
        PopupMenuButton<String>(
          tooltip: 'Options for $name',
          icon: const Icon(Icons.more_vert_rounded, color: AppColors.muted, size: 21),
          onSelected: (v) => v == 'edit' ? onEdit() : onDelete(),
          itemBuilder: (_) => const [
            PopupMenuItem(value: 'edit', child: Text('Edit')),
            PopupMenuItem(value: 'delete', child: Text('Delete', style: TextStyle(color: AppColors.red))),
          ],
        ),
      ]),
    );
  }
}
