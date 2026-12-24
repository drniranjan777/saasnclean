import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// Owners with more than one store can switch; staff stay in their own.
final canSwitchStoreProvider =
    Provider<bool>((ref) => (ref.watch(sessionProvider).user?.isOwner ?? false) && (ref.watch(storesProvider).value?.length ?? 0) > 0);

Future<void> pickStore(BuildContext context) => showAppSheet<void>(
      context,
      title: 'Choose a store',
      subtitle: 'The whole app shows the store you choose',
      builder: (c, _) => [
        Consumer(builder: (c, ref, _) {
          final now = ref.watch(storeScopeProvider);
          final stores = ref.watch(storesProvider).value ?? const [];
          Widget row(String? id, String name, String hint, IconData icon) => InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () {
                  ref.read(storeScopeProvider.notifier).pick(id);
                  Navigator.pop(c);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: Row(children: [
                    IconTile(icon, tone: id == now ? Tone.orange : Tone.blue, size: 44),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(name, style: c.text.bodyLarge?.copyWith(fontWeight: FontWeight.w700, fontSize: 15)),
                        if (hint.isNotEmpty) Text(hint, maxLines: 1, overflow: TextOverflow.ellipsis, style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
                      ]),
                    ),
                    if (id == now) const Icon(Icons.check_circle_rounded, color: AppColors.accent),
                  ]),
                ),
              );
          return Column(children: [
            row(null, 'All stores', 'Everything together', Icons.apps_rounded),
            for (final l in stores) row(str(l['id']), str(l['name']), [str(l['addressLine']), if (l['isActive'] == false) 'closed'].where((s) => s.isNotEmpty).join(' · '), Icons.storefront_rounded),
          ]);
        }),
      ],
    );
