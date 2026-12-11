import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/utils/format.dart';
import '../../data/store_models.dart';
import '../../data/store_repository.dart';

/// A small rounded rating pill: "4.5 ★ (12)".
class RatingPill extends StatelessWidget {
  const RatingPill({super.key, required this.average, required this.count, this.compact = false});

  final double average;
  final int count;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    if (count == 0) {
      return Text('New', style: text.labelMedium?.copyWith(color: AppColors.textMuted, fontWeight: FontWeight.w600));
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.10), borderRadius: BorderRadius.circular(8)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Text(average.toStringAsFixed(1), style: text.labelMedium?.copyWith(color: AppColors.primaryDark, fontWeight: FontWeight.w800)),
        const SizedBox(width: 2),
        const Icon(Icons.star_rounded, size: 15, color: AppColors.primaryDark),
        if (!compact) ...[
          const SizedBox(width: 4),
          Text('($count)', style: text.labelSmall?.copyWith(color: AppColors.textMuted)),
        ],
      ]),
    );
  }
}

/// Heart button that toggles a store favourite, with an optimistic update.
class StoreFavoriteButton extends ConsumerStatefulWidget {
  const StoreFavoriteButton({super.key, required this.storeId, required this.isFavorite, this.filledBackground = false});

  final String storeId;
  final bool isFavorite;
  final bool filledBackground;

  @override
  ConsumerState<StoreFavoriteButton> createState() => _StoreFavoriteButtonState();
}

class _StoreFavoriteButtonState extends ConsumerState<StoreFavoriteButton> {
  late bool _fav = widget.isFavorite;
  bool _busy = false;

  @override
  void didUpdateWidget(StoreFavoriteButton oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isFavorite != widget.isFavorite) _fav = widget.isFavorite;
  }

  Future<void> _toggle() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _fav = !_fav; // optimistic
    });
    try {
      await toggleStoreFavorite(ref, widget.storeId, isFavorite: !_fav);
    } catch (e) {
      if (!mounted) return;
      setState(() => _fav = !_fav); // revert
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(ApiException.from(e).message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final icon = Icon(
      _fav ? Icons.favorite_rounded : Icons.favorite_border_rounded,
      color: _fav ? AppColors.accent : (widget.filledBackground ? AppColors.text : AppColors.textMuted),
      size: 22,
    );
    return Semantics(
      button: true,
      label: _fav ? 'Remove from favourites' : 'Add to favourites',
      child: InkResponse(
        onTap: _toggle,
        radius: 24,
        child: widget.filledBackground
            ? Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.92), shape: BoxShape.circle),
                child: icon,
              )
            : Padding(padding: const EdgeInsets.all(8), child: icon),
      ),
    );
  }
}

/// Square store logo thumbnail, falling back to a tinted monogram.
class StoreThumb extends StatelessWidget {
  const StoreThumb({super.key, required this.name, this.imageUrl, this.size = 64});

  final String name;
  final String? imageUrl;
  final double size;

  @override
  Widget build(BuildContext context) {
    final url = mediaUrl(imageUrl);
    final monogram = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      color: AppColors.surfaceMuted,
      child: Text(
        name.isEmpty ? '?' : name.characters.first.toUpperCase(),
        style: TextStyle(fontSize: size * 0.4, fontWeight: FontWeight.w800, color: AppColors.secondary),
      ),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: url == null
          ? monogram
          : CachedNetworkImage(
              imageUrl: url,
              width: size,
              height: size,
              fit: BoxFit.cover,
              placeholder: (_, _) => Container(width: size, height: size, color: AppColors.surfaceMuted),
              errorWidget: (_, _, _) => monogram,
            ),
    );
  }
}

/// A store row used in discovery, search and favourites lists.
class StoreCardTile extends StatelessWidget {
  const StoreCardTile({super.key, required this.store});

  final StoreCard store;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final closed = store.isOpen == false;
    final subtitle = [store.vendorName, store.city].where((s) => s != null && s.isNotEmpty).join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: AppColors.border)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => context.push('/stores/${store.id}'),
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StoreThumb(name: store.name, imageUrl: store.logoUrl ?? store.bannerUrl, size: 68),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(store.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                          ),
                          if (store.isSponsored) ...[
                            const SizedBox(width: 6),
                            const _Badge(label: 'Ad'),
                          ],
                        ],
                      ),
                      if (subtitle.isNotEmpty)
                        Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
                      const SizedBox(height: 8),
                      Row(children: [
                        RatingPill(average: store.ratingAverage, count: store.ratingCount, compact: true),
                        const SizedBox(width: 10),
                        if (store.distanceLabel != null) ...[
                          const Icon(Icons.near_me_outlined, size: 14, color: AppColors.textMuted),
                          const SizedBox(width: 3),
                          Flexible(child: Text(store.distanceLabel!, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.labelMedium?.copyWith(color: AppColors.textMuted))),
                        ],
                        const Spacer(),
                        Text(
                          closed ? 'Closed' : 'Open',
                          style: text.labelMedium?.copyWith(
                            color: closed ? AppColors.error : AppColors.primary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ]),
                    ],
                  ),
                ),
                StoreFavoriteButton(storeId: store.id, isFavorite: store.isFavorite),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(color: AppColors.secondary.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(6)),
      child: Text(label, style: Theme.of(context).textTheme.labelSmall?.copyWith(color: AppColors.secondary, fontWeight: FontWeight.w700)),
    );
  }
}
