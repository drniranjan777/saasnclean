import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/kit.dart';
import '../alerts/new_orders.dart';

/// Bottom tabs with the big New bill button in the middle. Workshop staff, who don't bill, get Receiving
/// instead of Customers and no button.
class AppShell extends ConsumerWidget {
  const AppShell({super.key, required this.shell});
  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(roleProvider);
    final waiting = ref.watch(newOrdersProvider.select((n) => n.total));
    final bills = can(role, Cap.ordersCreate);

    ref.listen(newOrdersProvider.select((n) => n.arrived), (_, order) {
      if (order == null) return;
      HapticFeedback.heavyImpact();
      final m = ScaffoldMessenger.of(context)..hideCurrentMaterialBanner();
      m.showMaterialBanner(MaterialBanner(
        backgroundColor: AppColors.accentTint,
        dividerColor: Colors.transparent,
        leading: const IconTile(Icons.notifications_active_rounded, tone: Tone.orange),
        content: Text('New order #${order['orderNumber']}${str(order['customerName']).isEmpty ? '' : ' from ${order['customerName']}'}',
            style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
        actions: [
          TextButton(onPressed: m.hideCurrentMaterialBanner, child: const Text('Later')),
          FilledButton(
            onPressed: () {
              m.hideCurrentMaterialBanner();
              context.push(Routes.order(str(order['id'])));
            },
            child: const Text('Open'),
          ),
        ],
      ));
    });

    // (branch, icon, chosen icon, label, badge)
    final tabs = [
      (0, Icons.space_dashboard_outlined, Icons.space_dashboard_rounded, 'Home', 0),
      (1, Icons.receipt_long_outlined, Icons.receipt_long_rounded, 'Orders', waiting),
      if (can(role, Cap.customersView))
        (2, Icons.people_outline_rounded, Icons.people_rounded, 'Customers', 0)
      else
        (3, Icons.inventory_2_outlined, Icons.inventory_2_rounded, 'Receiving', 0),
      (4, Icons.grid_view_outlined, Icons.grid_view_rounded, 'More', 0),
    ];

    Widget item((int, IconData, IconData, String, int) t) {
      final on = shell.currentIndex == t.$1;
      final color = on ? AppColors.blue : AppColors.muted;
      return Expanded(
        child: Semantics(
          selected: on,
          button: true,
          label: '${t.$4}${t.$5 > 0 ? ', ${t.$5} new' : ''}',
          excludeSemantics: true,
          child: InkResponse(
            radius: 44,
            onTap: () => shell.goBranch(t.$1, initialLocation: on),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              Badge(
                isLabelVisible: t.$5 > 0,
                backgroundColor: AppColors.accentDeep,
                label: Text(t.$5 > 99 ? '99+' : '${t.$5}'),
                child: Icon(on ? t.$3 : t.$2, color: color, size: 25),
              ),
              const SizedBox(height: 3),
              Text(t.$4, maxLines: 1, style: context.text.labelSmall?.copyWith(color: color, fontWeight: on ? FontWeight.w800 : FontWeight.w600)),
            ]),
          ),
        ),
      );
    }

    return Scaffold(
      body: shell,
      floatingActionButtonLocation: FloatingActionButtonLocation.centerDocked,
      floatingActionButton: bills && MediaQuery.viewInsetsOf(context).bottom == 0
          ? Container(
              width: 62,
              height: 62,
              decoration: const BoxDecoration(shape: BoxShape.circle, boxShadow: [BoxShadow(color: Color(0x5500857A), blurRadius: 16, offset: Offset(0, 6))]),
              child: FloatingActionButton(
                heroTag: 'new-bill',
                tooltip: 'New bill',
                elevation: 0,
                highlightElevation: 0,
                backgroundColor: AppColors.accent,
                foregroundColor: Colors.white,
                shape: const CircleBorder(side: BorderSide(color: Colors.white, width: 4)),
                onPressed: () => context.push(Routes.pos),
                child: const Icon(Icons.add_rounded, size: 32),
              ),
            )
          : null,
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x14062C5A), blurRadius: 18, offset: Offset(0, -4))]),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 66,
            child: Row(children: [
              for (final t in tabs.take(2)) item(t),
              if (bills) const SizedBox(width: 74),
              for (final t in tabs.skip(2)) item(t),
            ]),
          ),
        ),
      ),
    );
  }
}
