import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/brand_text.dart';
import '../data/location_models.dart';
import '../data/location_repository.dart';

/// In place of the pin code in a country without them: opens the list of areas we pick up from.
class AreaField extends StatelessWidget {
  const AreaField({super.key, required this.area, required this.city, required this.onPicked, this.error});

  final String area;
  final String city;
  final ValueChanged<ServiceArea> onPicked;
  final String? error;

  Future<void> _open(BuildContext context) async {
    FocusScope.of(context).unfocus();
    final picked = await showModalBottomSheet<ServiceArea>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => const FractionallySizedBox(heightFactor: 0.8, child: _AreaList()),
    );
    if (picked != null) onPicked(picked);
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    return Semantics(
      button: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => _open(context),
        child: InputDecorator(
          isEmpty: area.isEmpty,
          decoration: InputDecoration(hintText: 'Choose your area', errorText: error, errorMaxLines: 3, suffixIcon: const Icon(Icons.keyboard_arrow_down_rounded)),
          child: area.isEmpty ? null : Text([area, city].where((s) => s.isNotEmpty).join(', '), style: text.bodyLarge),
        ),
      ),
    );
  }
}

class _AreaList extends ConsumerStatefulWidget {
  const _AreaList();

  @override
  ConsumerState<_AreaList> createState() => _AreaListState();
}

class _AreaListState extends ConsumerState<_AreaList> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    Widget message(String s) => Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(s, textAlign: TextAlign.center, style: text.bodyLarge?.copyWith(color: AppColors.textMuted))));
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: TextField(
            decoration: const InputDecoration(hintText: 'Search area or emirate', prefixIcon: Icon(Icons.search_rounded)),
            onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
          ),
        ),
        Expanded(
          child: switch (ref.watch(serviceableAreasProvider)) {
            AsyncData(:final value) => () {
                final shown = value.where((a) => a.label.toLowerCase().contains(_query)).toList();
                if (value.isEmpty) return message("We aren't picking up from any area yet.");
                if (shown.isEmpty) return message("We don't pick up from there yet.");
                return ListView.builder(
                  itemCount: shown.length,
                  itemBuilder: (c, i) => ListTile(
                    leading: const Icon(Icons.location_on_outlined, color: AppColors.primary),
                    title: Text(shown[i].pincode),
                    subtitle: Text(shown[i].city ?? ''),
                    onTap: () => Navigator.pop(c, shown[i]),
                  ),
                );
              }(),
            AsyncError(:final error) => Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                message(ApiException.from(error).message),
                TextButton(onPressed: () => ref.invalidate(serviceableAreasProvider), child: const Text('Try again')),
              ]),
            _ => const Center(child: CircularProgressIndicator()),
          },
        ),
      ]),
    );
  }
}
