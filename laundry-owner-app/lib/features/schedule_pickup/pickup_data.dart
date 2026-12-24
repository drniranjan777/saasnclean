import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';
import 'pickup_rules.dart';

FutureProvider<ApiResult> _get(String path) => FutureProvider.autoDispose((ref) {
      ref.watch(storeScopeProvider);
      return ref.watch(apiProvider).get('/admin/pickup/$path');
    });

final pickupSummaryProvider = _get('summary');
final pickupSettingsProvider = _get('settings');
final pickupSlotsProvider = _get('slots');
final slotOverridesProvider = _get('slot-overrides');
final dateExceptionsProvider = _get('date-exceptions');
final chargeRulesProvider = _get('delivery-charges');
final pickupStoresProvider = _get('locations');

/// The rules are the owner's to change; branch staff read them
final pickupOwnerProvider = Provider.autoDispose<bool>((ref) => can(ref.watch(roleProvider), Cap.settings));

/// Load everything on these tabs again after a change: the rules show up in each other's tabs and in the activity log
void refreshPickup(WidgetRef ref) {
  for (final p in [pickupSummaryProvider, pickupSettingsProvider, pickupSlotsProvider, slotOverridesProvider, dateExceptionsProvider, chargeRulesProvider, pickupStoresProvider]) {
    ref.invalidate(p);
  }
  ref.invalidate(pagedProvider);
}

/// Pull to refresh for a tab with several loads
Future<void> reload(WidgetRef ref, List<FutureProvider<ApiResult>> providers) async {
  providers.forEach(ref.invalidate);
  await Future.wait([for (final p in providers) ref.read(p.future)]);
}

/// Send a change, say how it went, and load the tabs again
Future<void> savePickup(BuildContext context, WidgetRef ref, String message, Future<ApiResult> Function(Api api) send) async {
  try {
    await send(ref.read(apiProvider));
    if (!context.mounted) return;
    toast(context, message);
    refreshPickup(ref);
  } catch (e) {
    if (context.mounted) toastError(context, e);
  }
}

/// Two loads shown as one
AsyncValue<(A, B)> both<A, B>(AsyncValue<A> a, AsyncValue<B> b) => switch ((a, b)) {
      (AsyncValue(hasValue: true), AsyncValue(hasValue: true)) => AsyncData((a.value as A, b.value as B)),
      (AsyncError(:final error, :final stackTrace), _) || (_, AsyncError(:final error, :final stackTrace)) => AsyncError(error, stackTrace),
      _ => const AsyncLoading(),
    };

class ReadOnlyNote extends StatelessWidget {
  const ReadOnlyNote({super.key});

  @override
  Widget build(BuildContext context) =>
      const Banner2('Only the owner can change these settings. You can view them for your store.', tone: Tone.slate, icon: Icons.lock_outline_rounded);
}

class DayPicker extends StatelessWidget {
  const DayPicker({super.key, required this.value, required this.onChanged});
  final List<int> value;
  final ValueChanged<List<int>>? onChanged;

  @override
  Widget build(BuildContext context) => Wrap(spacing: 8, runSpacing: 6, children: [
        for (var i = 0; i < 7; i++)
          FilterChip(
            label: Text(weekdays[i]),
            selected: value.contains(i),
            onSelected: onChanged == null ? null : (on) => onChanged!([for (var d = 0; d < 7; d++) if (d == i ? on : value.contains(d)) d]),
          ),
      ]);
}

/// Edit and delete, in a card's corner
class EditMenu extends StatelessWidget {
  const EditMenu({super.key, required this.name, required this.onEdit, required this.onDelete});
  final String name;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) => PopupMenuButton<VoidCallback>(
        tooltip: 'Edit or delete $name',
        icon: const Icon(Icons.more_vert_rounded, color: AppColors.slate),
        onSelected: (f) => f(),
        itemBuilder: (_) => [
          PopupMenuItem(value: onEdit, child: const Text('Edit')),
          PopupMenuItem(value: onDelete, child: const Text('Delete', style: TextStyle(color: AppColors.red))),
        ],
      );
}

/// id → name of the stores the user may see
Map<String, String> storeNames(WidgetRef ref) => {for (final l in ref.watch(storesProvider).value ?? const <Map<String, dynamic>>[]) str(l['id']): str(l['name'])};
