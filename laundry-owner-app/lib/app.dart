import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/config/env.dart';
import 'core/router/router.dart';
import 'core/router/routes.dart';
import 'core/session/session.dart';
import 'core/session/subscription.dart';
import 'core/theme/app_theme.dart';
import 'features/pos/offline_bills.dart';
import 'features/pos/offline_bills_screen.dart';
import 'features/subscription/subscription_screen.dart';

class OwnerApp extends ConsumerStatefulWidget {
  const OwnerApp({super.key});

  @override
  ConsumerState<OwnerApp> createState() => _OwnerAppState();
}

class _OwnerAppState extends ConsumerState<OwnerApp> {
  late final AppLifecycleListener _life;

  @override
  void initState() {
    super.initState();
    // Back in view: has the owner changed this person's level or store meanwhile?
    _life = AppLifecycleListener(onResume: () {
      ref.read(sessionProvider.notifier).check();
      ref.read(subscriptionProvider.notifier).check();
      ref.read(offlineBillsProvider.notifier).start();
    });
    // Now, and whenever someone signs in
    ref.listenManual(sessionProvider.select((s) => s.user?.id), (_, id) {
      if (id != null) Future.microtask(() => ref.read(subscriptionProvider.notifier).load());
    }, fireImmediately: true);
    // Bills of an earlier day without internet, and the price list for the next one
    Future.microtask(() {
      if (mounted && ref.read(sessionProvider).signedIn) ref.read(offlineBillsProvider.notifier).start();
    });
  }

  @override
  void dispose() {
    _life.dispose();
    super.dispose();
  }

  void _openOffline() {
    final router = ref.read(routerProvider);
    if (router.state.matchedLocation != Routes.offlineBills) router.push(Routes.offlineBills);
  }

  @override
  Widget build(BuildContext context) {
    final locked = ref.watch(sessionProvider.select((s) => s.signedIn)) && (ref.watch(subscriptionProvider.select((s) => s?.locked)) ?? false);
    return MaterialApp.router(
        title: Env.appName,
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        routerConfig: ref.watch(routerProvider),
        // Big system fonts stay readable without breaking the layout
        builder: (context, child) => MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.3,
          // Over everything while the business's subscription has ended; what was open stays open behind it
          child: Stack(children: [OfflineStrip(onOpen: _openOffline, child: child!), if (locked) const Positioned.fill(child: LockScreen())]),
        ),
      );
  }
}
