import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/config/env.dart';
import 'core/router/router.dart';
import 'core/session/session.dart';
import 'core/theme/app_theme.dart';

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
    _life = AppLifecycleListener(onResume: () => ref.read(sessionProvider.notifier).check());
  }

  @override
  void dispose() {
    _life.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp.router(
        title: Env.appName,
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        routerConfig: ref.watch(routerProvider),
        // Big system fonts stay readable without breaking the layout
        builder: (context, child) => MediaQuery.withClampedTextScaling(maxScaleFactor: 1.3, child: child!),
      );
}
