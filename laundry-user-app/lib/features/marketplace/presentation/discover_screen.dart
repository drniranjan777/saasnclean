import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../data/store_repository.dart';
import 'widgets/store_card.dart';

/// Browse stores near the customer, ranked by distance, rating and reliability.
class DiscoverStoresScreen extends ConsumerWidget {
  const DiscoverStoresScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stores = ref.watch(nearbyStoresProvider);
    final locating = ref.watch(deviceOriginProvider);

    return Scaffold(
      backgroundColor: AppColors.surfaceMuted,
      appBar: AppBar(
        title: const Text('Stores near you'),
        actions: [
          IconButton(
            tooltip: 'Favourite stores',
            onPressed: () => context.push('/stores/favorites'),
            icon: const Icon(Icons.favorite_border_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: _SearchBar(onTap: () => context.push('/stores/search')),
          ),
          // A quiet hint while (or if) we have no location to rank by.
          if (locating.isLoading)
            const _LocatingStrip()
          else if (locating.hasValue && locating.value == null)
            const _NoLocationStrip(),
          Expanded(
            child: AsyncView(
              value: stores,
              onRetry: () => ref.invalidate(nearbyStoresProvider),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    icon: Icons.storefront_outlined,
                    title: 'No stores yet',
                    message: 'There are no stores available in the marketplace right now. Please check back soon.',
                  );
                }
                return RefreshIndicator(
                  color: AppColors.primary,
                  onRefresh: () {
                    ref.invalidate(deviceOriginProvider);
                    return ref.refresh(nearbyStoresProvider.future);
                  },
                  child: ListView.builder(
                    padding: const EdgeInsets.only(top: 4, bottom: 24),
                    itemCount: list.length,
                    itemBuilder: (_, i) => StoreCardTile(store: list[i]),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// A read-only field that opens the store search screen.
class _SearchBar extends StatelessWidget {
  const _SearchBar({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: AppColors.border)),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
          child: Row(children: [
            const Icon(Icons.search, color: AppColors.textMuted),
            const SizedBox(width: 10),
            Text('Search stores, services…', style: text.bodyLarge?.copyWith(color: AppColors.textMuted)),
          ]),
        ),
      ),
    );
  }
}

class _LocatingStrip extends StatelessWidget {
  const _LocatingStrip();

  @override
  Widget build(BuildContext context) => const _InfoStrip(
        icon: Icons.my_location,
        child: Text('Finding stores near you…'),
      );
}

class _NoLocationStrip extends StatelessWidget {
  const _NoLocationStrip();

  @override
  Widget build(BuildContext context) => const _InfoStrip(
        icon: Icons.location_off_outlined,
        child: Text('Turn on location to sort stores by distance. Showing top-rated stores for now.'),
      );
}

class _InfoStrip extends StatelessWidget {
  const _InfoStrip({required this.icon, required this.child});

  final IconData icon;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(color: AppColors.tealTint, borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Icon(icon, size: 18, color: AppColors.deepTeal),
        const SizedBox(width: 10),
        Expanded(child: DefaultTextStyle.merge(style: Theme.of(context).textTheme.bodySmall?.copyWith(color: AppColors.text), child: child)),
      ]),
    );
  }
}
