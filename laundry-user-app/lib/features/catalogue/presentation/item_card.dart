import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/format.dart';
import '../../cart/application/cart_controller.dart';
import '../data/catalogue_models.dart';
import '../../../core/theme/brand_text.dart';
import 'item_visual.dart';

void showError(BuildContext context, Object error) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(ApiException.from(error).message)));
}

/// Grid tile: picture, name, store price (with the old price struck through) and Add / − n +.
class ItemCard extends ConsumerWidget {
  const ItemCard({super.key, required this.item, this.categoryIcon});

  final CatalogueItem item;
  final String? categoryIcon;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme.branded;
    final quantity = ref.watch(cartProvider.select((c) => c.value?.quantityOf(item.id) ?? 0));
    final favorite = ref.watch(favoritesProvider.select((f) => f.value?.any((x) => x.item.id == item.id) ?? false));

    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: quantity > 0 ? AppColors.primary : AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push('/item/${item.id}'),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (item.discountPercent > 0)
                    _Badge(text: '-${item.discountPercent}%')
                  else if (item.isLimitedOffer)
                    const _Badge(text: 'Offer'),
                  const Spacer(),
                  InkResponse(
                    radius: 18,
                    onTap: () => ref.read(favoritesProvider.notifier).toggle(item.id).catchError((Object e) {
                      if (context.mounted) showError(context, e);
                    }),
                    child: Icon(favorite ? Icons.favorite : Icons.favorite_border,
                        size: 20, color: favorite ? AppColors.error : AppColors.textMuted),
                  ),
                ],
              ),
              Center(child: ItemVisual(imageUrl: item.imageUrl, icon: item.icon, name: item.name, categoryIcon: categoryIcon, size: 64)),
              const SizedBox(height: 8),
              Text(item.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(fontWeight: FontWeight.w600)),
              Text(item.subCategoryName ?? item.categoryName ?? '', maxLines: 1, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
              const Spacer(),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(rupees(item.price), style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.secondary)),
                        if (item.wasPrice != null)
                          Text(rupees(item.wasPrice!),
                              style: text.bodySmall?.copyWith(color: AppColors.textMuted, decoration: TextDecoration.lineThrough)),
                      ],
                    ),
                  ),
                  QuantityStepper(itemId: item.id, quantity: quantity),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(color: AppColors.accentDeep, borderRadius: BorderRadius.circular(6)),
      child: Text(text, style: Theme.of(context).textTheme.branded.labelSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w600)),
    );
  }
}

/// "+" when the item isn't in the cart, else − n +. Changes the line without colour / size.
/// [roomy] (Home) starts with an "Add" button and has 44 px touch targets.
class QuantityStepper extends ConsumerStatefulWidget {
  const QuantityStepper({super.key, required this.itemId, required this.quantity, this.roomy = false});

  final String itemId;
  final int quantity;
  final bool roomy;

  @override
  ConsumerState<QuantityStepper> createState() => _QuantityStepperState();
}

class _QuantityStepperState extends ConsumerState<QuantityStepper> {
  bool _busy = false;

  Future<void> _step(int delta) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(cartProvider.notifier).stepPlain(widget.itemId, delta);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const spinner = Center(child: SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)));
    Widget circle(IconData icon, String label, VoidCallback onTap, {bool filled = true}) => Semantics(
          button: true,
          label: label,
          child: InkResponse(
            onTap: _busy ? null : onTap,
            radius: 22,
            child: Container(
              width: widget.roomy ? 44 : 32,
              height: widget.roomy ? 44 : 32,
              alignment: Alignment.center,
              child: Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(color: filled ? AppColors.primary : AppColors.primaryTint, shape: BoxShape.circle),
                child: Icon(icon, size: 18, color: filled ? Colors.white : AppColors.primary),
              ),
            ),
          ),
        );

    if (widget.quantity == 0) {
      if (!widget.roomy) return circle(Icons.add, 'Add', () => _step(1));
      return OutlinedButton(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(84, 44),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: Theme.of(context).textTheme.branded.labelLarge?.copyWith(fontWeight: FontWeight.w700),
        ),
        onPressed: _busy ? null : () => _step(1),
        child: _busy
            ? const SizedBox(width: 40, child: spinner)
            : const Row(mainAxisSize: MainAxisSize.min, children: [Text('Add'), SizedBox(width: 4), Icon(Icons.add, size: 18)]),
      );
    }
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        circle(Icons.remove, 'Remove one', () => _step(-1), filled: false),
        SizedBox(
          width: 28,
          child: _busy ? spinner : Text('${widget.quantity}', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
        circle(Icons.add, 'Add one', () => _step(1)),
      ],
    );
  }
}
