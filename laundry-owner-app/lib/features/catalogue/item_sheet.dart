import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'catalogue_data.dart';
import 'cloth_icons.dart';
import 'icon_picker.dart';
import 'price_list_page.dart';
import '../shared/weight.dart' as weight;

/// Add an item ([item] null) or edit one, with its price in each service. True when something was saved.
Future<bool> showItemSheet(BuildContext context, WidgetRef ref, {required List<Map<String, dynamic>> categories, Map<String, dynamic>? item, String categoryId = ''}) async {
  var cat = str(item?['categoryId'] ?? categoryId);
  var sub = str(item?['subCategoryId']);
  var name = str(item?['name']), brand = str(item?['brand']), icon = str(item?['icon']), image = str(item?['imageUrl']);
  var price = item == null ? '' : plainPrice(item['basePrice'] ?? item['price']);
  final byService = item?['servicePricesOnly'] == true; // no price of its own
  if (byService) price = '';
  final old = item == null || byService ? null : wasPrice(item);
  var oldPrice = old == null ? '' : plainPrice(old);
  var discount = toInt(item?['discountPercent']) == 0 ? '' : '${toInt(item?['discountPercent'])}';
  String join(Object? v) => v is List ? v.join(', ') : '';
  var colors = join(item?['colors']), sizes = join(item?['sizes']);
  var addOn = item?['isAddOn'] == true, limited = item?['isLimitedOffer'] == true;
  var perKg = weight.perKg(item);
  final edits = <String, PriceEdit>{}; // by service
  // Set once the item itself is saved, so trying again after a failed price never adds the item twice
  var id = str(item?['id']);

  final ok = await showFormSheet(
    context,
    title: item == null ? 'Add item' : 'Edit item',
    subtitle: item == null ? null : str(item['name']),
    fields: (c, set) {
      final category = categories.where((x) => x['id'] == cat).firstOrNull;
      final subs = asList(category?['subCategories']);
      final auto = iconFor(name: name, categoryIcon: category?['icon']);
      return [
        AppField(label: 'Item name', hint: 'e.g. Silk Saree', initial: name, onChanged: (v) => set(() => name = v)),
        AppDropdown<String>(
          label: item == null ? 'Category' : 'Category (fixed once added)',
          value: cat,
          enabled: item == null,
          options: {for (final x in categories) str(x['id']): str(x['name'])},
          onChanged: (v) => set(() {
            cat = v ?? '';
            sub = '';
          }),
        ),
        if (subs.isNotEmpty)
          AppDropdown<String>(
            label: 'Sub-category (optional)',
            value: sub,
            options: {'': 'None', for (final x in subs) str(x['id']): str(x['name'])},
            onChanged: (v) => set(() => sub = v ?? ''),
          ),
        SwitchRow(title: 'Price is per kg', subtitle: 'The bill asks for the weight, like 1.2 or 2.5 kg. Only the store can bill it: customers don\'t see it in their app.', value: perKg, onChanged: (v) => set(() => perKg = v)),
        if (!byService) FieldRow([
          AppField(label: perKg ? 'Price per kg' : 'Price', prefix: currencyPrefix, kind: FieldKind.number, initial: price, onChanged: (v) => set(() => price = v)),
          AppField(label: 'Old price', hint: 'Optional', prefix: currencyPrefix, kind: FieldKind.number, initial: oldPrice, helper: 'Shown crossed out', onChanged: (v) => oldPrice = v),
        ]),
        _ServicePrices(itemId: id, usual: byService ? null : price, edits: edits, onChanged: () => set(() {})),
        IconField(value: icon, image: image, auto: auto, autoLabel: 'Automatic: ${auto.label}', onChanged: (v) => set(() => (icon: icon, image: image) = v)),
        FieldRow([
          AppField(label: 'Brand', hint: 'Optional', initial: brand, onChanged: (v) => brand = v),
          AppField(label: 'Discount %', hint: '0', kind: FieldKind.integer, maxLength: 3, initial: discount, onChanged: (v) => discount = v),
        ]),
        AppField(label: 'Colours', hint: 'White, Blue, Black', helper: 'Separate with commas', initial: colors, onChanged: (v) => colors = v),
        AppField(label: 'Sizes', hint: 'Single, Double, King', helper: 'Separate with commas', initial: sizes, onChanged: (v) => sizes = v),
        SwitchRow(title: 'Add-on', value: addOn, onChanged: (v) => set(() => addOn = v)),
        SwitchRow(title: 'Limited offer', value: limited, onChanged: (v) => set(() => limited = v)),
      ];
    },
    problem: () {
      if (name.trim().isEmpty) return 'Enter the item name';
      if (cat.isEmpty) return 'Choose a category';
      if (!byService && toPaise(price) <= 0) return 'Enter the price';
      if (oldPrice.isNotEmpty && toPaise(oldPrice) <= toPaise(price)) return 'The old price must be more than the price';
      if (toInt(discount) > 100) return 'The discount can be 100% at most';
      return null;
    },
    onSave: () async {
      final api = ref.read(apiProvider);
      final body = itemPayload(
          categoryId: cat, subCategoryId: sub, name: name, brand: brand, price: price, oldPrice: oldPrice, discount: discount, colors: colors, sizes: sizes, icon: icon, image: image, addOn: addOn, limited: limited, was: item);
      body['perKg'] = perKg;
      final saved = (id.isEmpty ? await api.post('/admin/items', body) : await api.put('/admin/items/$id', body)).map;
      if (id.isEmpty) id = str(saved['id']);
      if (perKg && saved['perKg'] != true) {
        ref.invalidate(catalogueProvider);
        throw ApiException("The item is saved, but this store's server can't bill by weight yet. Please ask NClean support to update it.");
      }
      try {
        for (final e in edits.entries.where((e) => e.value.changed)) {
          await api.put('/admin/services/${e.key}/prices', {
            'prices': [{...e.value.payload, 'itemId': id}],
          });
        }
      } catch (e) {
        ref.invalidate(catalogueProvider);
        throw ApiException('The item is saved, but not all service prices: ${ApiException.from(e).message}');
      }
      return item == null ? 'Item added' : 'Item saved';
    },
  );
  if (ok && context.mounted) {
    ref.invalidate(catalogueProvider);
    ref.invalidate(servicesProvider); // the service prices follow it
  }
  return ok;
}

/// The item's price in each service that is on; blank uses the price above.
class _ServicePrices extends ConsumerWidget {
  const _ServicePrices({required this.itemId, required this.usual, required this.edits, required this.onChanged});
  final String itemId;
  final String? usual; // null: the item has no price of its own
  final Map<String, PriceEdit> edits;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.text;
    final value = ref.watch(servicePricesProvider);
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 4, 8),
      decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(14)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Price by service', style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
        Text(usual == null ? 'It can\'t be billed with a service until its price is set. Switch off what you don\'t offer.' : 'Blank uses the store or item price. Switch off what you don\'t offer.', style: t.bodySmall?.copyWith(color: AppColors.muted)),
        const SizedBox(height: 6),
        ...value.when(
          loading: () => const [Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator()))],
          error: (e, _) => [Banner2(ApiException.from(e).message, tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(servicePricesProvider))],
          data: (list) => [
            for (final s in list) _row(context, s, edits.putIfAbsent(str(s.service['id']), () => PriceEdit(s.byItem[itemId] ?? {'itemId': itemId}))),
          ],
        ),
      ]),
    );
  }

  Widget _row(BuildContext context, ServicePrices s, PriceEdit e) {
    final name = str(s.service['name']);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [
        Expanded(child: Text(name, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w600, color: e.available ? AppColors.text : AppColors.muted))),
        const SizedBox(width: 8),
        PriceBox(
          key: ValueKey(s.service['id']),
          label: '$name price',
          initial: e.price,
          usual: usual,
          enabled: e.available,
          onChanged: (v) => e.price = v == '.' ? '' : v,
        ),
        Semantics(
          label: '$name offered',
          child: Switch(
            value: e.available,
            onChanged: (v) {
              e.available = v;
              onChanged();
            },
          ),
        ),
      ]),
    );
  }
}
