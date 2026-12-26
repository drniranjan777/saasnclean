import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/utils/format.dart';
import '../../../../core/widgets/ui_kit.dart';
import '../../../cart/application/cart_controller.dart';
import '../../../catalogue/data/catalogue_models.dart';
import '../../../catalogue/data/catalogue_repository.dart';
import '../../../catalogue/presentation/item_card.dart';
import '../../../catalogue/presentation/item_visual.dart';
import '../../../../core/theme/brand_text.dart';

/// The store's categories as coloured tiles; each opens its price list.
class ServiceGrid extends StatelessWidget {
  const ServiceGrid({super.key, required this.categories});

  final List<Category> categories;

  static const _tones = [
    (AppColors.primary, AppColors.primaryTint),
    (AppColors.accentText, AppColors.accentTint),
    (AppColors.skyDeep, AppColors.skyTint),
    (AppColors.violet, AppColors.violetTint),
    (AppColors.success, AppColors.successTint),
    (AppColors.warning, AppColors.warningTint),
  ];

  @override
  Widget build(BuildContext context) {
    final n = categories.length;
    final wide = n < 3 || n == 4; // two a row, so that no row has a hole
    final columns = n == 1 ? 1 : (wide ? 2 : 3);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SectionHeader('What needs cleaning?', padding: EdgeInsets.fromLTRB(16, 26, 16, 12)),
        for (var row = 0; row < n; row += columns)
          Padding(
            padding: EdgeInsets.fromLTRB(16, row == 0 ? 0 : 10, 16, 0),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (var i = row; i < row + columns; i++) ...[
                    if (i > row) const SizedBox(width: 10),
                    Expanded(child: i < n ? _tile(context, i, wide) : const SizedBox.shrink()),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }

  /// Name on top, a large picture at the bottom, on the tile's own colour
  Widget _tile(BuildContext context, int i, bool wide) {
    final c = categories[i];
    final (color, tint) = _tones[i % _tones.length];
    final photo = c.imageUrl != null, picture = garmentPicture(name: c.name, icon: c.icon);
    final radius = BorderRadius.circular(22);
    return Material(
      color: tint,
      borderRadius: radius,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push('/category/${c.id}'),
        child: Stack(
          children: [
            Positioned(right: -26, bottom: -30, child: Container(width: 118, height: 118, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.55)))),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 8, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(c.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.branded.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: AppColors.secondary, height: 1.2)),
                  const SizedBox(height: 6),
                  Align(
                    alignment: Alignment.bottomRight,
                    child: photo
                        ? ItemVisual(imageUrl: c.imageUrl, icon: c.icon, name: c.name, size: 72)
                        : picture != null
                            ? Image.asset(picture, width: 78, height: 78, excludeFromSemantics: true)
                            : Padding(padding: const EdgeInsets.all(12), child: Icon(iconFor(icon: c.icon, name: c.name), color: color, size: 50)),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Popular services of the chosen category and sub-category, addable straight to the cart.
class PopularServices extends ConsumerWidget {
  const PopularServices({
    super.key,
    required this.categories,
    required this.category,
    required this.subCategory,
    required this.onCategory,
    required this.onSubCategory,
  });

  final List<Category> categories;
  final Category category;
  final SubCategory? subCategory;
  final ValueChanged<Category> onCategory;
  final ValueChanged<SubCategory?> onSubCategory;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final key = (category.id, subCategory?.id);
    final items = ref.watch(categoryItemsProvider(key));
    void openCategory() => context.push('/category/${category.id}${subCategory == null ? '' : '?sub=${subCategory!.id}'}');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeader('Popular services', action: 'See all', onAction: openCategory, padding: const EdgeInsets.fromLTRB(16, 20, 8, 4)),
        if (categories.length > 1)
          _ChipRow(
            children: [
              for (final c in categories) _Chip(label: c.name, selected: c.id == category.id, onTap: () => onCategory(c)),
            ],
          ),
        if (category.subCategories.isNotEmpty)
          _ChipRow(
            children: [
              _Chip(label: 'All', selected: subCategory == null, small: true, onTap: () => onSubCategory(null)),
              for (final s in category.subCategories) _Chip(label: s.name, selected: s.id == subCategory?.id, small: true, onTap: () => onSubCategory(s)),
            ],
          ),
        const SizedBox(height: 4),
        items.when(
          skipLoadingOnRefresh: true,
          loading: () => const SizedBox(height: 160, child: Center(child: CircularProgressIndicator(color: AppColors.primary))),
          error: (e, _) => LoadProblem(error: e, onRetry: () => ref.invalidate(categoryItemsProvider(key))),
          data: (list) {
            if (list.isEmpty) {
              return Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
                child: Text('Nothing here at your store yet.', style: text.bodyMedium?.copyWith(color: AppColors.textMuted)),
              );
            }
            return Column(
              children: [
                for (final item in list.take(4)) _ServiceRow(item: item, categoryIcon: category.icon),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                    onPressed: openCategory,
                    child: const Text('See More'),
                  ),
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// A failed load inside the page: the message and Try again.
class LoadProblem extends StatelessWidget {
  const LoadProblem({super.key, required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
        child: AppCard(
          child: Column(
            children: [
              const Icon(Icons.cloud_off_rounded, color: AppColors.textMuted, size: 32),
              const SizedBox(height: 8),
              SizedBox(width: double.infinity, child: Text(ApiException.from(error).message, textAlign: TextAlign.center)),
              TextButton(onPressed: onRetry, child: const Text('Try again')),
            ],
          ),
        ),
      );
}

class _ChipRow extends StatelessWidget {
  const _ChipRow({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Row(children: children),
      );
}

/// The pill is lower than its 44 px touch area.
class _Chip extends StatelessWidget {
  const _Chip({required this.label, required this.selected, required this.onTap, this.small = false});

  final String label;
  final bool selected;
  final bool small;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    final radius = BorderRadius.circular(22);
    final (background, foreground) = small
        ? (selected ? AppColors.accentTint : Colors.transparent, selected ? AppColors.accentText : AppColors.textMuted)
        : (selected ? AppColors.primary : Colors.white, selected ? Colors.white : AppColors.text);
    return Semantics(
      selected: selected,
      button: true,
      child: InkWell(
        borderRadius: radius,
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 48, minWidth: 48),
          padding: const EdgeInsets.all(4),
          alignment: Alignment.center,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            padding: EdgeInsets.symmetric(horizontal: small ? 14 : 16, vertical: small ? 7 : 10),
            decoration: BoxDecoration(
              color: background,
              borderRadius: radius,
              border: small ? null : Border.all(color: selected ? AppColors.primary : AppColors.border),
            ),
            child: Text(label, style: text.labelLarge?.copyWith(color: foreground, fontWeight: selected ? FontWeight.w700 : FontWeight.w600)),
          ),
        ),
      ),
    );
  }
}

/// One service: picture, name, a short line, store price (old price struck through), discount and Add / − n +.
class _ServiceRow extends ConsumerWidget {
  const _ServiceRow({required this.item, this.categoryIcon});

  final CatalogueItem item;
  final String? categoryIcon;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final quantity = ref.watch(cartProvider.select((c) => c.value?.quantityOf(item.id) ?? 0));
    final description = (item.description ?? '').trim();
    final line = item.isLimitedOffer
        ? 'Limited Time Offer'
        : (description.isNotEmpty ? description.split('\n').first : (item.subCategoryName ?? item.categoryName ?? ''));
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 5, 16, 5),
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: quantity > 0 ? AppColors.primary : const Color(0xFFEDF1F7), width: quantity > 0 ? 1.5 : 1),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => context.push('/item/${item.id}'),
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                ItemVisual(imageUrl: item.imageUrl, icon: item.icon, name: item.name, categoryIcon: categoryIcon, size: 72),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(item.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                          ),
                          if (item.discountPercent > 0)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                              decoration: BoxDecoration(color: AppColors.accentTint, borderRadius: BorderRadius.circular(8)),
                              child: Text(
                                '-${item.discountPercent}%',
                                style: text.labelSmall?.copyWith(color: AppColors.accentText, fontWeight: FontWeight.w800),
                              ),
                            ),
                        ],
                      ),
                      if (line.isNotEmpty)
                        Text(
                          line,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: text.bodySmall?.copyWith(color: item.isLimitedOffer ? AppColors.accentText : AppColors.textMuted),
                        ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Expanded(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              alignment: Alignment.centerLeft,
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                crossAxisAlignment: CrossAxisAlignment.baseline,
                                textBaseline: TextBaseline.alphabetic,
                                children: [
                                  Text(rupees(item.price), style: text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.secondary)),
                                  if (item.wasPrice != null) ...[
                                    const SizedBox(width: 6),
                                    Text(
                                      rupees(item.wasPrice!),
                                      style: text.bodySmall?.copyWith(color: AppColors.textMuted, decoration: TextDecoration.lineThrough),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          QuantityStepper(itemId: item.id, quantity: quantity, roomy: true),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
