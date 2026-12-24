import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/cart/application/cart_controller.dart';
import '../../features/orders/data/orders_repository.dart';
import '../theme/app_theme.dart';
import '../theme/brand_text.dart';

/// Bottom navigation for the signed-in app: Home, Favourites, Cart (with item count), Account.
/// The selected tab is blue on a soft pill; the cart count is orange.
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
    (Icons.favorite_border_rounded, Icons.favorite_rounded, 'Favourites'),
    (Icons.shopping_cart_outlined, Icons.shopping_cart_rounded, 'Cart'),
    (Icons.person_outline_rounded, Icons.person_rounded, 'Account'),
  ];

  /// Back from a page over the tabs (checkout, pickup, an order…): Home's order cards may be out of date.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final onTop = ModalRoute.isCurrentOf(context) ?? true;
    if (onTop && !_onTop) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) ref.invalidate(recentOrdersProvider);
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
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x140A1C56), blurRadius: 18, offset: Offset(0, -4))]),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 68,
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
                      onTap: () => shell.goBranch(i, initialLocation: i == shell.currentIndex),
                      child: Builder(builder: (context) {
                        final on = shell.currentIndex == i;
                        final color = on ? AppColors.primary : AppColors.textMuted;
                        return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 3),
                            decoration: BoxDecoration(color: on ? AppColors.primaryTint : Colors.transparent, borderRadius: BorderRadius.circular(16)),
                            child: Badge(
                              isLabelVisible: i == 2 && count > 0,
                              label: Text(count > 99 ? '99+' : '$count'),
                              backgroundColor: AppColors.accentDeep,
                              child: Icon(on ? _tabs[i].$2 : _tabs[i].$1, color: color, size: 25),
                            ),
                          ),
                          const SizedBox(height: 2),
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
