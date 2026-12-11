import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../data/store_repository.dart';
import 'widgets/store_card.dart';

/// Stores the customer has hearted.
class StoreFavoritesScreen extends ConsumerWidget {
  const StoreFavoritesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final favorites = ref.watch(favoriteStoresProvider);
    return Scaffold(
      backgroundColor: AppColors.surfaceMuted,
      appBar: AppBar(title: const Text('Favourite stores')),
      body: AsyncView(
        value: favorites,
        onRetry: () => ref.invalidate(favoriteStoresProvider),
        data: (list) {
          if (list.isEmpty) {
            return EmptyState(
              icon: Icons.favorite_border_rounded,
              title: 'No favourite stores yet',
              message: 'Tap the heart on a store to save it here for quick reordering.',
              actionLabel: 'Browse stores',
              onAction: () => context.go('/stores'),
            );
          }
          return RefreshIndicator(
            color: AppColors.primary,
            onRefresh: () => ref.refresh(favoriteStoresProvider.future),
            child: ListView.builder(
              padding: const EdgeInsets.only(top: 8, bottom: 24),
              itemCount: list.length,
              itemBuilder: (_, i) => StoreCardTile(store: list[i]),
            ),
          );
        },
      ),
    );
  }
}
