import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/status.dart';
import 'staff_sheet.dart';
import 'team_groups.dart';

final staffProvider = FutureProvider.autoDispose((ref) async {
  final store = ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/staff', query: {'locationId': store})).list;
});

/// The owner's staff accounts, by store: who can sign in, and what they may do.
class TeamScreen extends ConsumerStatefulWidget {
  const TeamScreen({super.key});

  @override
  ConsumerState<TeamScreen> createState() => _TeamScreenState();
}

class _TeamScreenState extends ConsumerState<TeamScreen> {
  String _q = '';
  String _role = '';

  @override
  Widget build(BuildContext context) {
    final staff = ref.watch(staffProvider);
    final scope = ref.watch(storeScopeProvider);
    final stores = [for (final l in ref.watch(storesProvider).value ?? const <Map<String, dynamic>>[]) if (scope == null || l['id'] == scope) l];
    final all = staff.value;
    int n(String role) => all!.where((r) => role.isEmpty || r['role'] == role).length;
    return Scaffold(
      appBar: AppBar(title: const Text('Team')),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'add-staff',
        backgroundColor: AppColors.blue,
        foregroundColor: Colors.white,
        onPressed: () => editStaff(context, ref),
        icon: const Icon(Icons.person_add_alt_1_rounded),
        label: const Text('Add staff'),
      ),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: SearchBox(hint: 'Name, email or mobile', onChanged: (q) => setState(() => _q = q))),
        ChipRow(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          value: _role,
          options: {
            '': 'Everyone${all == null ? '' : ' ${n('')}'}',
            for (final r in staffRoles.entries) r.key: '${r.value.$1}${all == null ? '' : ' ${n(r.key)}'}',
          },
          onChanged: (v) => setState(() => _role = v),
        ),
        Expanded(
          child: AsyncBody(
            value: staff,
            onRefresh: () => ref.refresh(staffProvider.future),
            data: (rows) {
              final filtered = _q.isNotEmpty || _role.isNotEmpty;
              final groups = groupStaff(filterStaff(rows, role: _role, query: _q), stores, withEmpty: !filtered);
              return PageList(padding: pagePad.copyWith(bottom: 96), children: [
                if (groups.isEmpty)
                  EmptyState(
                    icon: Icons.groups_outlined,
                    title: filtered ? 'Nobody matches' : 'No staff yet',
                    message: filtered ? 'Try another name or level.' : 'Add a branch manager, counter staff or workshop staff for each store.',
                  ),
                for (final g in groups) ...[
                  Row(children: [
                    const Icon(Icons.storefront_rounded, size: 19, color: AppColors.blue),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text('${g.store['name']} (${g.staff.length})',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                    ),
                    if (g.store['isActive'] == false) const Pill('Inactive store'),
                    if (g.store['isActive'] == true) TextButton(onPressed: () => editStaff(context, ref, storeId: str(g.store['id'])), child: const Text('Add')),
                  ]),
                  if (g.staff.isEmpty) const Banner2('No staff at this store yet. You can still run it yourself.', tone: Tone.slate),
                  for (final r in g.staff) _StaffCard(r, key: ValueKey(r['id'])),
                ],
              ]);
            },
          ),
        ),
      ]),
    );
  }
}

class _StaffCard extends ConsumerWidget {
  const _StaffCard(this.r, {super.key});
  final Map<String, dynamic> r;

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final on = r['isActive'] != false;
    if (on &&
        !await confirm(context, title: "Switch off ${r['name']}'s account?", message: "They can't sign in until you switch it on again.", action: 'Switch off', danger: true)) {
      return;
    }
    try {
      await ref.read(apiProvider).put('/admin/staff/${r['id']}', {'isActive': !on});
      ref.invalidate(staffProvider);
      if (context.mounted) toast(context, on ? '${r['name']} switched off' : '${r['name']} can sign in again');
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final on = r['isActive'] != false;
    final role = str(r['role']);
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Opacity(opacity: on ? 1 : 0.5, child: Avatar(str(r['name']))),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(r['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: on ? AppColors.navy : AppColors.muted)),
              const SizedBox(height: 4),
              Pill(roleLabel(role), tone: role == 'manager' ? Tone.blue : role == 'counter_staff' ? Tone.orange : Tone.violet),
              IconLine(Icons.mail_outline_rounded, str(r['email'])),
              IconLine(Icons.call_outlined, formatPhone(r['phone'])),
              IconLine(Icons.login_rounded, r['lastLoginAt'] == null ? 'Never signed in' : 'Signed in ${timeAgo(r['lastLoginAt'])}'),
            ]),
          ),
          IconButton.filledTonal(tooltip: 'Call ${r['name']}', onPressed: () => callPhone(context, r['phone']), icon: const Icon(Icons.call_rounded, size: 20)),
        ]),
        Row(children: [
          Expanded(
            child: Text(on ? 'Can sign in' : 'Switched off', textAlign: TextAlign.right, style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: on ? AppColors.green : AppColors.red)),
          ),
          const SizedBox(width: 6),
          Semantics(label: '${r['name']} can sign in', child: Switch(value: on, onChanged: (_) => _toggle(context, ref))),
          IconButton(tooltip: 'Edit ${r['name']}', onPressed: () => editStaff(context, ref, staff: r), icon: const Icon(Icons.edit_outlined, size: 20, color: AppColors.slate)),
        ]),
      ]),
    );
  }
}
