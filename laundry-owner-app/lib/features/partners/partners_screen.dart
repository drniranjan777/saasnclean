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
import '../shared/password_field.dart';
import '../shared/status.dart';

final partnersProvider = FutureProvider.autoDispose((ref) async {
  ref.watch(storeScopeProvider);
  return (await ref.watch(apiProvider).get('/admin/delivery-boys')).list;
});

final _mobile = RegExp(r'^[6-9]\d{9}$');
final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

/// Delivery partners. The owner and the manager add, edit and switch them off; the front desk sees who to call.
class PartnersScreen extends ConsumerWidget {
  const PartnersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final manage = can(ref.watch(roleProvider), Cap.partnersManage);
    return Scaffold(
      appBar: AppBar(title: const Text('Delivery partners')),
      floatingActionButton: manage
          ? FloatingActionButton.extended(
              heroTag: 'add-partner',
              backgroundColor: AppColors.blue,
              foregroundColor: Colors.white,
              onPressed: () => editPartner(context, ref),
              icon: const Icon(Icons.person_add_alt_1_rounded),
              label: const Text('Add partner'),
            )
          : null,
      body: AsyncBody(
        value: ref.watch(partnersProvider),
        onRefresh: () => ref.refresh(partnersProvider.future),
        data: (all) {
          final on = all.where((d) => d['isActive'] == true).toList();
          final off = all.where((d) => d['isActive'] != true).toList();
          return PageList(padding: pagePad.copyWith(bottom: 96), children: [
            if (all.isEmpty)
              EmptyState(
                icon: Icons.two_wheeler_rounded,
                title: 'No delivery partners yet',
                message: manage ? 'Add the people who pick up and deliver for you.' : 'The branch manager or the owner can add them.',
              ),
            for (final d in on) _PartnerCard(d, manage: manage),
            if (off.isNotEmpty) SectionTitle('Switched off (${off.length})'),
            for (final d in off) _PartnerCard(d, manage: manage),
          ]);
        },
      ),
    );
  }
}

class _PartnerCard extends ConsumerWidget {
  const _PartnerCard(this.d, {required this.manage});
  final Map<String, dynamic> d;
  final bool manage;

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final on = d['isActive'] == true;
    final busy = toInt(d['activeOrders']);
    if (on &&
        !await confirm(context,
            title: 'Switch off ${d['name']}?',
            message: "They can't be given new orders until you switch them on again.${busy > 0 ? ' They still have ${plural(busy, 'active order')}.' : ''}",
            action: 'Switch off',
            danger: true)) {
      return;
    }
    try {
      await ref.read(apiProvider).put('/admin/delivery-boys/${d['id']}', {'isActive': !on});
      ref.invalidate(partnersProvider);
      if (context.mounted) toast(context, on ? '${d['name']} switched off' : '${d['name']} is active again');
    } catch (e) {
      if (context.mounted) toastError(context, e);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final on = d['isActive'] == true;
    final owner = ref.watch(roleProvider) == 'admin';
    final store = str(asMap(d['location'])['name']);
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Opacity(opacity: on ? 1 : 0.5, child: Avatar(str(d['name']))),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(d['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: on ? AppColors.navy : AppColors.muted)),
              Text(formatPhone(d['phone']), style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
              if (str(d['email']).isNotEmpty) IconLine(Icons.mail_outline_rounded, str(d['email'])),
              if (owner) IconLine(Icons.storefront_outlined, store.isEmpty ? 'No store' : store),
            ]),
          ),
          IconButton.filledTonal(tooltip: 'Call ${d['name']}', onPressed: () => callPhone(context, d['phone']), icon: const Icon(Icons.call_rounded, size: 20)),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(
            child: Wrap(spacing: 6, runSpacing: 6, children: [
              Pill('${count(d['activeOrders'])} active', tone: toInt(d['activeOrders']) > 0 ? Tone.blue : Tone.slate),
              Pill('${count(d['totalDelivered'])} delivered', tone: toInt(d['totalDelivered']) > 0 ? Tone.green : Tone.slate),
              if (!on && !manage) const Pill('Switched off', tone: Tone.red),
            ]),
          ),
          if (manage) ...[
            IconButton(tooltip: 'Edit ${d['name']}', onPressed: () => editPartner(context, ref, d), icon: const Icon(Icons.edit_outlined, size: 20, color: AppColors.slate)),
            Semantics(label: '${d['name']} is active', child: Switch(value: on, onChanged: (_) => _toggle(context, ref))),
          ],
        ]),
      ]),
    );
  }
}

/// Add a partner, or edit [d]. The mobile number is their sign-in to the partner app.
Future<void> editPartner(BuildContext context, WidgetRef ref, [Map<String, dynamic>? d]) async {
  final owner = ref.read(roleProvider) == 'admin';
  var stores = const <Map<String, dynamic>>[];
  if (owner) {
    try {
      stores = [for (final l in await ref.read(storesProvider.future)) if (l['isActive'] == true || l['id'] == d?['locationId']) l];
    } catch (e) {
      if (context.mounted) toastError(context, e);
      return;
    }
    if (!context.mounted) return;
  }
  var name = str(d?['name']);
  var phone = mobileDigits(d?['phone']);
  var email = str(d?['email']);
  var password = '';
  final had = str(d?['locationId']);
  String? store = had.isNotEmpty ? had : (ref.read(storeScopeProvider) ?? str(stores.firstOrNull?['id']));

  await showFormSheet(
    context,
    title: d == null ? 'Add delivery partner' : 'Edit ${d['name']}',
    subtitle: 'They sign in to the partner app with this mobile number and an OTP.',
    action: d == null ? 'Add partner' : 'Save',
    problem: () {
      if (name.trim().isEmpty) return 'Enter their name';
      if (!_mobile.hasMatch(phone)) return 'Enter a valid 10-digit mobile number; it is their login';
      if (email.trim().isNotEmpty && !_email.hasMatch(email.trim())) return 'Enter a valid email or leave it blank';
      if (owner && !stores.any((l) => l['id'] == store)) return 'Choose the store they work at';
      return null;
    },
    fields: (c, set) => [
      AppField(label: 'Full name *', initial: name, maxLength: 100, onChanged: (v) => name = v),
      AppField(label: 'Mobile number (login) *', initial: phone, kind: FieldKind.phone, prefix: '+91 ', onChanged: (v) => phone = v),
      if (owner)
        AppDropdown<String>(
            label: 'Works at store *', value: store, options: {for (final l in stores) str(l['id']): str(l['name'])}, onChanged: (v) => set(() => store = v)),
      AppField(label: 'Email (optional)', initial: email, kind: FieldKind.email, onChanged: (v) => email = v),
      PasswordField(
        label: d == null ? 'Password (optional)' : 'New password (optional)',
        helper: d == null ? 'Email and password are only for the older email login.' : 'Leave empty to keep the current one.',
        onChanged: (v) => password = v,
      ),
    ],
    onSave: () async {
      final body = {
        'name': name.trim(),
        'phone': phone,
        'email': email.trim(),
        if (owner) 'locationId': store,
        if (password.isNotEmpty) 'password': password,
      };
      final api = ref.read(apiProvider);
      d == null ? await api.post('/admin/delivery-boys', body) : await api.put('/admin/delivery-boys/${d['id']}', body);
      ref.invalidate(partnersProvider);
      return d == null ? '${name.trim()} added' : 'Saved';
    },
  );
}
