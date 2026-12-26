import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'weight.dart';

/// Every item the store offers at the store's prices, by name ('' = no store). A category that fails to load is left out.
final storeCatalogueProvider = FutureProvider.autoDispose.family<List<Map<String, dynamic>>, String>((ref, storeId) async {
  final api = ref.watch(apiProvider);
  final categories = (await api.get('/categories')).list;
  final lists = await Future.wait(categories.map((c) async {
    try {
      final items = (await api.get('/categories/${c['id']}/items', query: {'limit': 200, 'locationId': storeId})).map['items'];
      return [for (final i in asList(items)) {...i, 'categoryName': c['name']}];
    } on ApiException {
      return const <Map<String, dynamic>>[];
    }
  }));
  return lists.expand((l) => l).toList()..sort((a, b) => str(a['name']).toLowerCase().compareTo(str(b['name']).toLowerCase()));
});

List<Map<String, dynamic>> searchCatalogue(List<Map<String, dynamic>> items, String query) {
  final q = query.trim().toLowerCase();
  return q.isEmpty ? items : [for (final i in items) if ('${i['name']} ${i['categoryName']}'.toLowerCase().contains(q)) i];
}

/// Choose one item of the store's catalogue. [showPrice] is off where the clothes are only counted.
Future<Map<String, dynamic>?> pickCatalogueItem(BuildContext context, {required String storeId, required String title, bool showPrice = true}) =>
    showSheetWidget<Map<String, dynamic>>(context, _ItemPicker(storeId: storeId, title: title, showPrice: showPrice));

class _ItemPicker extends ConsumerStatefulWidget {
  const _ItemPicker({required this.storeId, required this.title, required this.showPrice});
  final String storeId;
  final String title;
  final bool showPrice;

  @override
  ConsumerState<_ItemPicker> createState() => _ItemPickerState();
}

class _ItemPickerState extends ConsumerState<_ItemPicker> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final items = ref.watch(storeCatalogueProvider(widget.storeId));
    return SheetFrame(title: widget.title, children: [
      SearchBox(hint: 'Shirt, saree, blanket…', onChanged: (q) => setState(() => _q = q)),
      SizedBox(
        height: 360,
        child: items.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => Center(child: TextButton(onPressed: () => ref.invalidate(storeCatalogueProvider(widget.storeId)), child: const Text("Couldn't load the items. Try again"))),
          data: (all) {
            final found = searchCatalogue(all, _q);
            if (found.isEmpty) return Center(child: Text(_q.isEmpty ? 'No items in the catalogue yet' : 'No item matches “$_q”', style: context.text.bodyMedium?.copyWith(color: AppColors.muted)));
            return ListView.separated(
              itemCount: found.length,
              separatorBuilder: (_, _) => const Divider(),
              itemBuilder: (_, i) => InkWell(
                onTap: () => Navigator.pop(context, found[i]),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 11),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(str(found[i]['name']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                        Text(str(found[i]['categoryName']), style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                      ]),
                    ),
                    if (widget.showPrice) Text(found[i]['servicePricesOnly'] == true ? 'By service' : priceText(found[i], found[i]['price']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                  ]),
                ),
              ),
            );
          },
        ),
      ),
    ]);
  }
}
