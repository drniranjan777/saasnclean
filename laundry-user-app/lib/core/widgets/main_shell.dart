import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/cart/application/cart_controller.dart';
import '../../features/orders/data/orders_repository.dart';
import '../theme/app_theme.dart';
import '../theme/brand_text.dart';

/// Bottom navigation for the signed-in app: Home, Orders, Cart (with item count), Favourites, Account, on a floating bar.
/// The selected tab's icon is white on the brand colour; the cart count is in the accent colour.
class MainShell extends ConsumerStatefulWidget {
  const MainShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  ConsumerState<MainShell> createState() => _MainShellState();
}

class _MainShellState extends ConsumerState<MainShell> {
  bool _onTop = true;

  static const _tabs = [
    (Icons.home_outlined, Icons.home_rounded, 'Home'),
    (Icons.receipt_long_outlined, Icons.receipt_long_rounded, 'Orders'),
    (Icons.shopping_cart_outlined, Icons.shopping_cart_rounded, 'Cart'),
    (Icons.favorite_border_rounded, Icons.favorite_rounded, 'Favourites'),
    (Icons.person_outline_rounded, Icons.person_rounded, 'Account'),
  ];

  void _refreshOrders() {
    ref.invalidate(recentOrdersProvider);
    ref.invalidate(ordersProvider);
  }

  void _open(int i) {
    // The Orders tab stays alive, so it asks the server again each time it is opened
    if (i == 1) _refreshOrders();
    widget.shell.goBranch(i, initialLocation: i == widget.shell.currentIndex);
  }

  /// Back from a page over the tabs (checkout, pickup, an order…): the orders may be out of date.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final onTop = ModalRoute.isCurrentOf(context) ?? true;
    if (onTop && !_onTop) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _refreshOrders();
      });
    }
    _onTop = onTop;
  }

  @override
  Widget build(BuildContext context) {
    final shell = widget.shell;
    final count = ref.watch(cartProvider.select((c) => c.value?.totalQuantity ?? 0));
    final text = Theme.of(context).textTheme.branded;
    return Scaffold(
      body: shell,
      backgroundColor: AppColors.surfaceMuted,
      bottomNavigationBar: SafeArea(
        top: false,
        minimum: const EdgeInsets.only(bottom: 10),
        child: Container(
          margin: const EdgeInsets.fromLTRB(12, 6, 12, 0),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(28),
            boxShadow: [BoxShadow(color: AppColors.secondary.withValues(alpha: 0.12), blurRadius: 24, offset: const Offset(0, 8))],
          ),
          child: SizedBox(
            height: 70,
            child: Row(children: [
              for (var i = 0; i < _tabs.length; i++)
                Expanded(
                  child: Semantics(
                    selected: shell.currentIndex == i,
                    button: true,
                    label: '${_tabs[i].$3}${i == 2 && count > 0 ? ', $count items' : ''}',
                    excludeSemantics: true,
                    child: InkResponse(
                      radius: 44,
                      onTap: () => _open(i),
                      child: Builder(builder: (context) {
                        final on = shell.currentIndex == i;
                        final color = on ? AppColors.primary : AppColors.textMuted;
                        return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 5),
                            decoration: BoxDecoration(color: on ? AppColors.primary : AppColors.primary.withValues(alpha: 0), borderRadius: BorderRadius.circular(18)),
                            child: Badge(
                              isLabelVisible: i == 2 && count > 0,
                              label: Text(count > 99 ? '99+' : '$count'),
                              backgroundColor: AppColors.accentDeep,
                              child: Icon(on ? _tabs[i].$2 : _tabs[i].$1, color: on ? Colors.white : color, size: 23),
                            ),
                          ),
                          const SizedBox(height: 3),
                          FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(_tabs[i].$3, style: text.labelMedium?.copyWith(color: color, fontWeight: on ? FontWeight.w700 : FontWeight.w500)),
                          ),
                        ]);
                      }),
                    ),
                  ),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}
