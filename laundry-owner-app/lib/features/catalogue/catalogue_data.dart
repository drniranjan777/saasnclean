import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/utils/format.dart';

final categoriesProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/categories')).list);

typedef Catalogue = ({List<Map<String, dynamic>> categories, List<Map<String, dynamic>> items});

/// The whole catalogue at once, so search and filters answer while you type (the API lists items per category only).
final catalogueProvider = FutureProvider.autoDispose<Catalogue>((ref) async {
  final api = ref.watch(apiProvider);
  final categories = await ref.watch(categoriesProvider.future);
  Future<List<Map<String, dynamic>>> all(String id) async {
    final out = <Map<String, dynamic>>[];
    for (var page = 1, pages = 1; page <= pages; page++) {
      final r = (await api.get('/categories/$id/items', query: {'page': page, 'limit': 200})).map;
      out.addAll(asList(r['items']));
      pages = toInt(r['totalPages']);
    }
    return out;
  }

  final lists = await Future.wait([for (final c in categories) all(str(c['id']))]);
  return (categories: categories, items: [for (final l in lists) ...l]);
});

/// All services, the switched-off ones too: { id, name, code, description, sortOrder, isActive, isDefault, pricedItems }
final servicesProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/admin/services')).list);

typedef ServicePrices = ({Map<String, dynamic> service, Map<String, Map<String, dynamic>> byItem});

/// Every service that is on, with its price row for each item
final servicePricesProvider = FutureProvider.autoDispose<List<ServicePrices>>((ref) async {
  final api = ref.watch(apiProvider);
  final on = (await ref.watch(servicesProvider.future)).where((s) => s['isActive'] == true).toList();
  final prices = await Future.wait([for (final s in on) api.get('/admin/services/${s['id']}/prices')]);
  return [
    for (var i = 0; i < on.length; i++) (service: on[i], byItem: {for (final r in asList(prices[i].map['items'])) str(r['itemId']): r}),
  ];
});

/// "Bed Sheets" → "bed-sheets", as the dashboard fills it in
String slugOf(String name) => name.trim().toLowerCase().replaceAll(RegExp(r'\s+'), '-');

List<String>? splitList(String s) {
  final out = [for (final x in s.split(',')) if (x.trim().isNotEmpty) x.trim()];
  return out.isEmpty ? null : out;
}

/// What the item form sends. [was] is the item being edited, or null for a new one.
Map<String, dynamic> itemPayload({
  required String categoryId,
  required String subCategoryId,
  required String name,
  required String brand,
  required String price,
  required String oldPrice,
  required String discount,
  required String colors,
  required String sizes,
  required String icon,
  String image = '',
  required bool addOn,
  required bool limited,
  Map<String, dynamic>? was,
}) =>
    {
      'categoryId': categoryId,
      'subCategoryId': subCategoryId.isEmpty ? null : subCategoryId,
      'name': name.trim(),
      'brand': brand.trim().isEmpty ? null : brand.trim(),
      'price': toNum(price),
      // The server ignores an emptied old price; one equal to the price is never shown as crossed out
      'originalPrice': oldPrice.isNotEmpty ? toNum(oldPrice) : (was?['originalPrice'] != null ? toNum(price) : null),
      'discountPercent': toInt(discount),
      'colors': splitList(colors),
      'sizes': splitList(sizes),
      'icon': icon.isEmpty ? null : icon,
      'imageUrl': image.isEmpty ? null : image,
      'isAddOn': addOn,
      'isLimitedOffer': limited,
    };

/// What to say when a delete fails: the server answers with the database's own words when something still uses it
String deleteProblem(Object error, String what, String users) {
  final message = ApiException.from(error).message;
  return message.contains('foreign key') ? '$what is used by $users, so it can\'t be deleted' : message;
}

/// The crossed-out price, or null when there is none worth showing
Object? wasPrice(Map<String, dynamic> item) => toPaise(item['originalPrice']) > toPaise(item['price']) ? item['originalPrice'] : null;
