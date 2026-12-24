import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/paged.dart';

/// Everyone who signed up in the app. The front desk finds and calls them; only the owner opens a customer's page.
class CustomersScreen extends ConsumerStatefulWidget {
  const CustomersScreen({super.key});

  @override
  ConsumerState<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends ConsumerState<CustomersScreen> {
  String _q = '';
  String _role = '';

  @override
  Widget build(BuildContext context) {
    final owner = can(ref.watch(roleProvider), Cap.customersManage);
    // A pasted "+91 98765 43210" is looked up as the 10 digits the server stores
    final phone = RegExp(r'^[+\d\s()-]+$').hasMatch(_q) ? mobileDigits(_q) : '';
    final query = pageQuery('/admin/users', 'users', {'search': phone.isEmpty ? _q : phone, 'role': _role, 'limit': 20});
    final list = ref.watch(pagedProvider(query));
    return Scaffold(
      appBar: AppBar(titleSpacing: 16, title: const Text('Customers')),
      body: Column(children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: SearchBox(hint: 'Name, mobile or email', onChanged: (q) => setState(() => _q = q))),
        // Branch staff only ever get customers
        if (owner)
          Align(
            alignment: Alignment.centerLeft,
            child: ChipRow(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              value: _role,
              options: const {'': 'Everyone', 'customer': 'Customers', 'admin': 'Owners'},
              onChanged: (v) => setState(() => _role = v),
            ),
          ),
        Expanded(
          child: AsyncBody(
            value: list,
            onRefresh: () => ref.refresh(pagedProvider(query).future),
            data: (p) => PageList(gap: 10, children: [
              if (p.rows.isEmpty)
                EmptyState(
                  icon: Icons.person_search_rounded,
                  title: 'No customers found',
                  message: _q.isEmpty ? 'People appear here once they sign up in the app.' : 'Nobody matches “$_q”. Try the mobile number.',
                )
              else
                Text('${count(p.total)} registered ${p.total == 1 ? 'account' : 'accounts'}', style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
              for (final u in p.rows) _CustomerCard(u, open: owner),
              ShowMore(query),
            ]),
          ),
        ),
      ]),
    );
  }
}

class _CustomerCard extends StatelessWidget {
  const _CustomerCard(this.u, {required this.open});
  final Map<String, dynamic> u;
  final bool open;

  @override
  Widget build(BuildContext context) {
    final name = str(u['name']).isEmpty ? 'No name yet' : str(u['name']);
    return AppCard(
      onTap: open ? () => context.push(Routes.customer(str(u['id']))) : null,
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
      child: Row(children: [
        Avatar(str(u['name'])),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            Text(formatPhone(u['phone']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
            Text(u['lastLoginAt'] == null ? 'Never signed in' : 'Last seen ${timeAgo(u['lastLoginAt'])}',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            if (u['isActive'] != true || u['role'] == 'admin')
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Wrap(spacing: 6, runSpacing: 6, children: [
                  if (u['isActive'] != true) const Pill('Blocked', tone: Tone.red, icon: Icons.block_rounded),
                  if (u['role'] == 'admin') Pill(roleLabel('admin'), tone: Tone.violet),
                ]),
              ),
          ]),
        ),
        if (mobileDigits(u['phone']).isNotEmpty)
          IconButton.filledTonal(tooltip: 'Call $name', onPressed: () => callPhone(context, u['phone']), icon: const Icon(Icons.call_rounded, size: 20)),
        if (open) const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
      ]),
    );
  }
}
