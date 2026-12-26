import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/env.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/brand_text.dart';
import '../../catalogue/data/catalogue_repository.dart';
import '../../onboarding/data/onboarding_repository.dart';
import '../../orders/data/orders_repository.dart';
import '../../pickup/data/pickup_repository.dart';
import '../../subscriptions/data/subscriptions_repository.dart';
import '../../wallet/data/wallet_repository.dart';
import 'widgets/home_cards.dart';
import 'widgets/home_catalogue.dart';
import 'widgets/home_header.dart';
import 'widgets/home_offers.dart';

/// Home: greeting, area and search; the order in progress; Schedule a pickup; categories; offers; wallet and
/// membership; popular services; order again; and how it works.
class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  String? _categoryId;
  String? _subCategoryId;

  Future<void> _refresh() async {
    ref.invalidate(promosProvider);
    ref.invalidate(categoryItemsProvider);
    ref.invalidate(categoriesProvider);
    ref.invalidate(pickupConfigProvider(null));
    ref.invalidate(recentOrdersProvider);
    ref.invalidate(mySubscriptionProvider);
    refreshWallet(ref);
    try {
      await ref.read(categoriesProvider.future);
    } catch (_) {
      // Shown in the page, with Try again
    }
  }

  @override
  Widget build(BuildContext context) {
    final categories = ref.watch(categoriesProvider);
    final tagline = ref.watch(appConfigProvider)?.tagline ?? '';

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        body: Column(
          children: [
            // Keeps the status bar readable once the header has scrolled away
            Container(height: MediaQuery.paddingOf(context).top, color: homeHeaderTop),
            Expanded(
              child: RefreshIndicator(
                color: AppColors.primary,
                onRefresh: _refresh,
                child: ListView(
                  padding: const EdgeInsets.only(bottom: 28),
                  children: [
                    const HomeHeader(),
                    const SizedBox(height: 18),
                    const LiveOrderCard(),
                    const HomeHero(),
                    ...categories.when(
                      skipLoadingOnRefresh: true,
                      data: (list) {
                        if (list.isEmpty) return const [HomeOffers(), SizedBox(height: 24), WalletMemberStrip()];
                        final category = list.firstWhere((c) => c.id == _categoryId, orElse: () => list.first);
                        final subs = category.subCategories;
                        final sub = subs.where((s) => s.id == _subCategoryId).firstOrNull; // none: all of the category, also items without one
                        return [
                          ServiceGrid(categories: list),
                          const HomeOffers(),
                          const SizedBox(height: 24),
                          const WalletMemberStrip(),
                          PopularServices(
                            categories: list,
                            category: category,
                            subCategory: sub,
                            onCategory: (c) => setState(() {
                              _categoryId = c.id;
                              _subCategoryId = null;
                            }),
                            onSubCategory: (s) => setState(() => _subCategoryId = s?.id),
                          ),
                        ];
                      },
                      loading: () => const [
                        SizedBox(height: 180, child: Center(child: CircularProgressIndicator(color: AppColors.primary))),
                        WalletMemberStrip(),
                      ],
                      error: (e, _) => [
                        LoadProblem(error: e, onRetry: _refresh),
                        const HomeOffers(),
                        const SizedBox(height: 24),
                        const WalletMemberStrip(),
                      ],
                    ),
                    const OrderAgainCard(),
                    const HowItWorks(),
                    const SizedBox(height: 28),
                    Center(child: Image.asset('assets/images/logo_wordmark.png', width: 130, semanticLabel: Env.appName)),
                    if (tagline.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(32, 8, 32, 0),
                        child: Text(tagline, textAlign: TextAlign.center, style: Theme.of(context).textTheme.branded.bodySmall?.copyWith(color: AppColors.textMuted)),
                      ),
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
