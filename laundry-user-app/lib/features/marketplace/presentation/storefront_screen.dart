import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/app_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/format.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../location/data/location_repository.dart';
import '../data/store_models.dart';
import '../data/store_repository.dart';
import 'widgets/store_card.dart';

/// One store's storefront: branding, rating, hours, offers, catalogue and services, with
/// a sticky "Order from this store" action that makes it the customer's active store.
class StorefrontScreen extends ConsumerWidget {
  const StorefrontScreen({super.key, required this.storeId});

  final String storeId;

  Future<void> _orderFromStore(BuildContext context, WidgetRef ref, Storefront store) async {
    final area = store.toServiceArea();
    if (area == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("This store hasn't published its service area yet.")),
      );
      return;
    }
    await ref.read(serviceAreaProvider.notifier).choose(area);
    if (context.mounted) context.go(Routes.home);
  }

  Future<void> _openCategory(BuildContext context, WidgetRef ref, Storefront store, String categoryId) async {
    final area = store.toServiceArea();
    if (area != null) await ref.read(serviceAreaProvider.notifier).choose(area);
    if (context.mounted) context.push('/category/$categoryId');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final storefront = ref.watch(storefrontProvider(storeId));
    return Scaffold(
      backgroundColor: AppColors.surfaceMuted,
      body: AsyncView(
        value: storefront,
        onRetry: () => ref.invalidate(storefrontProvider(storeId)),
        data: (store) => CustomScrollView(
          slivers: [
            _Banner(store: store),
            SliverToBoxAdapter(child: _Header(store: store)),
            if ((store.description ?? '').trim().isNotEmpty)
              SliverToBoxAdapter(child: _Section(title: 'About', child: Text(store.description!.trim(), style: Theme.of(context).textTheme.bodyMedium))),
            SliverToBoxAdapter(child: _InfoCard(store: store)),
            if (store.offers.isNotEmpty) SliverToBoxAdapter(child: _Offers(offers: store.offers)),
            if (store.categories.isNotEmpty)
              SliverToBoxAdapter(
                child: _Categories(store: store, onTap: (id) => _openCategory(context, ref, store, id)),
              ),
            if (store.services.isNotEmpty) SliverToBoxAdapter(child: _Services(services: store.services)),
            if (store.hours.isNotEmpty) SliverToBoxAdapter(child: _Hours(hours: store.hours)),
            const SliverToBoxAdapter(child: SizedBox(height: 100)),
          ],
        ),
      ),
      bottomNavigationBar: storefront.maybeWhen(
        data: (store) => _OrderBar(store: store, onOrder: () => _orderFromStore(context, ref, store)),
        orElse: () => null,
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.store});

  final Storefront store;

  @override
  Widget build(BuildContext context) {
    final banner = mediaUrl(store.bannerUrl);
    return SliverAppBar(
      pinned: true,
      expandedHeight: 180,
      backgroundColor: AppColors.secondary,
      foregroundColor: Colors.white,
      actions: [
        StoreFavoriteButton(storeId: store.id, isFavorite: store.isFavorite, filledBackground: true),
        const SizedBox(width: 8),
      ],
      flexibleSpace: FlexibleSpaceBar(
        background: banner == null
            ? const DecoratedBox(decoration: BoxDecoration(gradient: AppColors.brandGradient))
            : Stack(fit: StackFit.expand, children: [
                CachedNetworkImage(
                  imageUrl: banner,
                  fit: BoxFit.cover,
                  placeholder: (_, _) => const DecoratedBox(decoration: BoxDecoration(gradient: AppColors.brandGradient)),
                  errorWidget: (_, _, _) => const DecoratedBox(decoration: BoxDecoration(gradient: AppColors.brandGradient)),
                ),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.transparent, Colors.black45]),
                  ),
                ),
              ]),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.store});

  final Storefront store;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final closed = store.isOpen == false;
    return Transform.translate(
      offset: const Offset(0, -28),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: Colors.white, width: 3),
                boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.15), blurRadius: 10, offset: const Offset(0, 4))],
              ),
              child: StoreThumb(name: store.name, imageUrl: store.logoUrl, size: 76),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(store.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: text.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                    if ((store.vendorName ?? '').isNotEmpty)
                      Text('by ${store.vendorName}', maxLines: 1, overflow: TextOverflow.ellipsis, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
                    const SizedBox(height: 6),
                    Row(children: [
                      RatingPill(average: store.ratingAverage, count: store.ratingCount),
                      const SizedBox(width: 10),
                      Text(
                        closed ? 'Closed now' : 'Open now',
                        style: text.labelMedium?.copyWith(color: closed ? AppColors.error : AppColors.primary, fontWeight: FontWeight.w700),
                      ),
                    ]),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
      child: AppCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            child,
          ],
        ),
      ),
    );
  }
}

class _InfoCard extends StatelessWidget {
  const _InfoCard({required this.store});

  final Storefront store;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return _Section(
      title: 'Store details',
      child: Column(children: [
        if (store.fullAddress.isNotEmpty)
          _InfoRow(icon: Icons.location_on_outlined, label: store.fullAddress),
        if ((store.phone ?? '').isNotEmpty) _InfoRow(icon: Icons.call_outlined, label: store.phone!),
        if (store.minimumOrder != null && store.minimumOrder! > 0)
          _InfoRow(icon: Icons.shopping_bag_outlined, label: 'Minimum order ${rupees(store.minimumOrder!)}'),
        if (store.fullAddress.isEmpty && (store.phone ?? '').isEmpty && (store.minimumOrder == null || store.minimumOrder! <= 0))
          Align(alignment: Alignment.centerLeft, child: Text('No additional details.', style: text.bodyMedium?.copyWith(color: AppColors.textMuted))),
      ]),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 18, color: AppColors.deepTeal),
        const SizedBox(width: 10),
        Expanded(child: Text(label, style: Theme.of(context).textTheme.bodyMedium)),
      ]),
    );
  }
}

class _Offers extends StatelessWidget {
  const _Offers({required this.offers});

  final List<StoreOffer> offers;

  void _copy(BuildContext context, StoreOffer o) {
    Clipboard.setData(ClipboardData(text: o.code));
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Code ${o.code} copied')));
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return _Section(
      title: 'Offers',
      child: Column(
        children: [
          for (final o in offers)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(color: AppColors.accent.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(8)),
                  child: Text(o.headline, style: const TextStyle(color: AppColors.accent, fontWeight: FontWeight.w800, fontSize: 12)),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(o.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                    if (o.isStoreOffer) Text('This store', style: text.labelSmall?.copyWith(color: AppColors.primary)),
                  ]),
                ),
                TextButton.icon(onPressed: () => _copy(context, o), icon: const Icon(Icons.copy, size: 15), label: Text(o.code)),
              ]),
            ),
        ],
      ),
    );
  }
}

class _Categories extends StatelessWidget {
  const _Categories({required this.store, required this.onTap});

  final Storefront store;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) {
    return _Section(
      title: 'Browse services',
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final c in store.categories)
            ActionChip(
              label: Text(c.name),
              backgroundColor: AppColors.surfaceMuted,
              side: const BorderSide(color: AppColors.border),
              onPressed: () => onTap(c.id),
            ),
        ],
      ),
    );
  }
}

class _Services extends StatelessWidget {
  const _Services({required this.services});

  final List<StoreService> services;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return _Section(
      title: 'Services offered',
      child: Column(
        children: [
          for (final s in services)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                const Icon(Icons.check_circle_outline, size: 18, color: AppColors.primary),
                const SizedBox(width: 10),
                Expanded(child: Text(s.name, style: text.bodyMedium)),
              ]),
            ),
        ],
      ),
    );
  }
}

class _Hours extends StatelessWidget {
  const _Hours({required this.hours});

  final List<StoreHours> hours;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return _Section(
      title: 'Opening hours',
      child: Column(
        children: [
          for (final h in hours)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(children: [
                Expanded(child: Text(h.day, style: text.bodyMedium)),
                Text(h.label, style: text.bodyMedium?.copyWith(color: h.isClosed ? AppColors.textMuted : AppColors.text, fontWeight: FontWeight.w600)),
              ]),
            ),
        ],
      ),
    );
  }
}

class _OrderBar extends StatelessWidget {
  const _OrderBar({required this.store, required this.onOrder});

  final Storefront store;
  final VoidCallback onOrder;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: FilledButton.icon(
          onPressed: onOrder,
          icon: const Icon(Icons.storefront),
          label: const Text('Order from this store'),
        ),
      ),
    );
  }
}
