import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

final _searchProvider = FutureProvider.autoDispose.family<List<Map<String, dynamic>>, String>(
    (ref, q) async => asList((await ref.watch(apiProvider).get('/admin/users', query: {'search': q, 'limit': 10, 'role': 'customer'})).map['users']));

/// Search by name, phone or email; returns the tapped customer.
Future<Map<String, dynamic>?> pickCustomer(BuildContext context) => showSheetWidget<Map<String, dynamic>>(context, const _Picker());

class _Picker extends ConsumerStatefulWidget {
  const _Picker();

  @override
  ConsumerState<_Picker> createState() => _PickerState();
}

class _PickerState extends ConsumerState<_Picker> {
  String _q = '';

  @override
  Widget build(BuildContext context) => SheetFrame(title: 'Choose a customer', children: [
        SearchBox(hint: 'Name, phone or email', autofocus: true, onChanged: (q) => setState(() => _q = q)),
        // Steady height, so the sheet doesn't jump while typing
        ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 260),
          child: _q.length < 2
              ? const EmptyState(icon: Icons.person_search_rounded, title: 'Find a customer', message: 'Type at least 2 letters or digits.')
              : ref.watch(_searchProvider(_q)).when(
                    loading: () => const Center(child: CircularProgressIndicator()),
                    error: (e, _) => EmptyState(
                        icon: Icons.cloud_off_rounded, title: "Couldn't search", message: ApiException.from(e).message, action: 'Try again', onAction: () => ref.invalidate(_searchProvider(_q))),
                    data: (list) => list.isEmpty
                        ? const EmptyState(icon: Icons.search_off_rounded, title: 'No customer found', message: 'Check the spelling or try the phone number.')
                        : Column(children: [for (final u in list) _row(u)]),
                  ),
        ),
      ]);

  Widget _row(Map<String, dynamic> u) {
    final name = str(u['name']).isEmpty ? 'Unnamed' : str(u['name']);
    final small = context.text.bodySmall?.copyWith(color: AppColors.muted);
    return InkWell(
      onTap: () => Navigator.pop(context, u),
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 9),
        child: Row(children: [
          Avatar(name),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(formatPhone(u['phone']), style: small),
              if (str(u['email']).isNotEmpty) Text(str(u['email']), maxLines: 1, overflow: TextOverflow.ellipsis, style: small),
            ]),
          ),
          if (u['isActive'] == false) const Pill('Blocked', tone: Tone.red),
        ]),
      ),
    );
  }
}
