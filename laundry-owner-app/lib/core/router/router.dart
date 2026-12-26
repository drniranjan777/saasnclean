import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/login_screen.dart';
import '../../features/auth/splash_screen.dart';
import '../../features/billing/garments_screen.dart';
import '../../features/business/pincodes_screen.dart';
import '../../features/business/promo_codes_screen.dart';
import '../../features/business/subscriptions_screen.dart';
import '../../features/business/wallet_credits_screen.dart';
import '../../features/business/wallet_packages_screen.dart';
import '../../features/catalogue/categories_screen.dart';
import '../../features/catalogue/items_screen.dart';
import '../../features/catalogue/services_screen.dart';
import '../../features/customers/customer_screen.dart';
import '../../features/customers/customers_screen.dart';
import '../../features/home/home_screen.dart';
import '../../features/invoice_settings/invoice_settings_screen.dart';
import '../../features/invoices/invoices_screen.dart';
import '../../features/locations/locations_screen.dart';
import '../../features/more/more_screen.dart';
import '../../features/orders/history_screen.dart';
import '../../features/orders/order_screen.dart';
import '../../features/orders/orders_screen.dart';
import '../../features/partners/partners_screen.dart';
import '../../features/pos/offline_bills_screen.dart';
import '../../features/pos/pos_screen.dart';
import '../../features/receiving/receiving_screen.dart';
import '../../features/receiving/receiving_sheet_screen.dart';
import '../../features/reports/report_screen.dart';
import '../../features/reports/reports_screen.dart';
import '../../features/schedule_pickup/schedule_pickup_screen.dart';
import '../../features/settings/content_screen.dart';
import '../../features/settings/gst_screen.dart';
import '../../features/settings/payments_screen.dart';
import '../../features/shell/app_shell.dart';
import '../../features/subscription/subscription_screen.dart';
import '../../features/tags/tag_lookup_screen.dart';
import '../../features/team/team_screen.dart';
import '../session/session.dart';
import '../utils/roles.dart';
import 'routes.dart';

final rootNavigatorKey = GlobalKey<NavigatorState>();

final routerProvider = Provider<GoRouter>((ref) {
  // Routes are checked again whenever someone signs in or out, or their level changes
  final changed = ValueNotifier(0);
  ref.listen(sessionProvider, (_, _) => changed.value++);
  ref.onDispose(changed.dispose);

  /// A page only roles with [cap] may open; anyone else lands on Orders, which every store role can see.
  GoRoute page(String path, Cap cap, Widget Function(GoRouterState s) build) => GoRoute(
        path: path,
        parentNavigatorKey: rootNavigatorKey,
        redirect: (_, _) => can(ref.read(roleProvider), cap) ? null : Routes.orders,
        builder: (_, s) => build(s),
      );
  StatefulShellBranch tab(String path, Cap? cap, Widget Function(GoRouterState s) build) => StatefulShellBranch(routes: [
        GoRoute(
          path: path,
          redirect: (_, _) => cap == null || can(ref.read(roleProvider), cap) ? null : Routes.orders,
          builder: (_, s) => build(s),
        ),
      ]);

  final router = GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: Routes.splash,
    refreshListenable: changed,
    redirect: (_, s) {
      final signedIn = ref.read(sessionProvider).signedIn;
      final at = s.matchedLocation;
      if (at == Routes.splash) return null;
      if (!signedIn) return at == Routes.login ? null : Routes.login;
      return at == Routes.login || at == '/' ? Routes.home : null;
    },
    routes: [
      GoRoute(path: Routes.splash, builder: (_, _) => const SplashScreen()),
      GoRoute(path: Routes.login, builder: (_, _) => const LoginScreen()),
      StatefulShellRoute.indexedStack(
        parentNavigatorKey: rootNavigatorKey,
        builder: (_, _, shell) => AppShell(shell: shell),
        branches: [
          tab(Routes.home, null, (_) => const HomeScreen()),
          tab(Routes.orders, Cap.ordersView, (s) => OrdersScreen(stage: s.uri.queryParameters['stage'])),
          tab(Routes.customers, Cap.customersView, (_) => const CustomersScreen()),
          tab(Routes.receiving, Cap.receiving, (_) => const ReceivingScreen()),
          tab(Routes.more, null, (_) => const MoreScreen()),
        ],
      ),
      page('/order/:id', Cap.ordersView, (s) => OrderScreen(id: s.pathParameters['id']!)),
      page('/garments/:id', Cap.ordersView, (s) => GarmentsScreen(id: s.pathParameters['id']!)),
      page(Routes.tagLookup, Cap.ordersView, (_) => const TagLookupScreen()),
      page(Routes.history, Cap.ordersView, (s) => HistoryScreen(initial: s.uri.queryParameters)),
      page(Routes.pos, Cap.ordersCreate, (_) => const PosScreen()),
      page(Routes.offlineBills, Cap.ordersCreate, (_) => const OfflineBillsScreen()),
      page('/receiving-sheet/:id', Cap.receiving, (s) => ReceivingSheetScreen(id: s.pathParameters['id']!)),
      page('/customer/:id', Cap.customersManage, (s) => CustomerScreen(id: s.pathParameters['id']!)),
      page(Routes.invoices, Cap.invoicesView, (_) => const InvoicesScreen()),
      page(Routes.partners, Cap.partnersView, (_) => const PartnersScreen()),
      page(Routes.team, Cap.team, (_) => const TeamScreen()),
      page(Routes.schedulePickup, Cap.schedulePickup, (_) => const SchedulePickupScreen()),
      page(Routes.reports, Cap.reports, (_) => const ReportsScreen()),
      page('/report/:key', Cap.reports, (s) => ReportScreen(reportKey: s.pathParameters['key']!)),
      page(Routes.categories, Cap.catalogue, (_) => const CategoriesScreen()),
      page(Routes.items, Cap.catalogue, (_) => const ItemsScreen()),
      page(Routes.services, Cap.catalogue, (_) => const ServicesScreen()),
      page(Routes.locations, Cap.business, (_) => const LocationsScreen()),
      page(Routes.invoiceSettings, Cap.invoiceSettings, (_) => const InvoiceSettingsScreen()),
      page(Routes.walletCredits, Cap.business, (_) => const WalletCreditsScreen()),
      page(Routes.walletPackages, Cap.business, (_) => const WalletPackagesScreen()),
      page(Routes.subscriptions, Cap.business, (_) => const SubscriptionsScreen()),
      page(Routes.promoCodes, Cap.business, (_) => const PromoCodesScreen()),
      page(Routes.pincodes, Cap.business, (_) => const PincodesScreen()),
      page(Routes.gst, Cap.settings, (_) => const GstScreen()),
      page(Routes.payments, Cap.settings, (_) => const PaymentsScreen()),
      page(Routes.subscription, Cap.settings, (_) => const SubscriptionScreen()),
      page(Routes.content, Cap.settings, (_) => const ContentScreen()),
    ],
    errorBuilder: (c, _) => Scaffold(
      appBar: AppBar(title: const Text('Page not found')),
      body: Center(child: FilledButton(onPressed: () => c.go(Routes.home), child: const Text('Go to Home'))),
    ),
  );
  ref.onDispose(router.dispose);
  return router;
});
