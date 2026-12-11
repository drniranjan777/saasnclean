import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../data/store_models.dart';
import '../data/store_repository.dart';
import 'widgets/store_card.dart';

/// Search stores by name, vendor or city, with matching catalogue categories and services.
class StoreSearchScreen extends ConsumerStatefulWidget {
  const StoreSearchScreen({super.key});

  @override
  ConsumerState<StoreSearchScreen> createState() => _StoreSearchScreenState();
}

class _StoreSearchScreenState extends ConsumerState<StoreSearchScreen> {
  final _controller = TextEditingController();
  String _query = '';
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (mounted) setState(() => _query = value.trim());
    });
  }

  void _setQuery(String value) {
    _controller.text = value;
    _controller.selection = TextSelection.collapsed(offset: value.length);
    setState(() => _query = value.trim());
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final results = _query.length < 2 ? null : ref.watch(storeSearchProvider(_query));

    return Scaffold(
      backgroundColor: AppColors.surfaceMuted,
      appBar: AppBar(
        titleSpacing: 0,
        title: Padding(
          padding: const EdgeInsets.only(right: 16),
          child: TextField(
            controller: _controller,
            autofocus: true,
            textInputAction: TextInputAction.search,
            onChanged: _onChanged,
            decoration: InputDecoration(
              hintText: 'Search stores, services…',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _controller.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () {
                        _controller.clear();
                        setState(() => _query = '');
                      },
                    ),
              filled: true,
              fillColor: Colors.white,
              contentPadding: const EdgeInsets.symmetric(vertical: 0, horizontal: 12),
            ),
          ),
        ),
      ),
      body: _query.length < 2
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Text(
                  'Type at least 2 characters to search for stores.',
                  textAlign: TextAlign.center,
                  style: text.bodyMedium?.copyWith(color: AppColors.textMuted),
                ),
              ),
            )
          : AsyncView(
              value: results!,
              onRetry: () => ref.invalidate(storeSearchProvider(_query)),
              data: (data) {
                if (data.isEmpty) {
                  return EmptyState(
                    icon: Icons.search_off,
                    title: 'No matches',
                    message: 'Nothing matched "$_query". Try another name or service.',
                  );
                }
                return ListView(
                  padding: const EdgeInsets.only(top: 8, bottom: 24),
                  children: [
                    if (data.categories.isNotEmpty || data.services.isNotEmpty)
                      _Suggestions(
                        categories: data.categories,
                        services: data.services,
                        onTap: _setQuery,
                      ),
                    if (data.stores.isNotEmpty) ...[
                      const SectionHeader('Stores'),
                      for (final s in data.stores) StoreCardTile(store: s),
                    ],
                  ],
                );
              },
            ),
    );
  }
}

/// Matching categories and services shown as tappable chips that refine the search.
class _Suggestions extends StatelessWidget {
  const _Suggestions({required this.categories, required this.services, required this.onTap});

  final List<StoreCategory> categories;
  final List<StoreService> services;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) {
    final labels = <String>{...categories.map((c) => c.name), ...services.map((s) => s.name)}.toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SectionHeader('Services & categories'),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final label in labels)
                ActionChip(
                  label: Text(label),
                  backgroundColor: Colors.white,
                  side: const BorderSide(color: AppColors.border),
                  onPressed: () => onTap(label),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
