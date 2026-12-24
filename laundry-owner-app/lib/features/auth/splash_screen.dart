import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/config/env.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';

/// The mark springs in, then the full logo, then the app opens.
class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key});

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));

  @override
  void initState() {
    super.initState();
    ref.read(sessionProvider.notifier).check();
    _c.forward().whenComplete(() {
      if (mounted) context.go(ref.read(sessionProvider).signedIn ? Routes.home : Routes.login);
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pop = CurvedAnimation(parent: _c, curve: const Interval(0, 0.5, curve: Curves.easeOutBack));
    final word = CurvedAnimation(parent: _c, curve: const Interval(0.35, 0.75, curve: Curves.easeOutCubic));
    return Scaffold(
      backgroundColor: Colors.white,
      body: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ScaleTransition(scale: pop, child: Image.asset('assets/images/logo_mark.png', width: 112)),
          const SizedBox(height: 26),
          FadeTransition(
            opacity: word,
            child: SlideTransition(
              position: Tween(begin: const Offset(0, 0.25), end: Offset.zero).animate(word),
              child: Image.asset('assets/images/logo_full.png', width: 270, semanticLabel: Env.appName),
            ),
          ),
          const SizedBox(height: 34),
          const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: AppColors.accent)),
        ]),
      ),
    );
  }
}
