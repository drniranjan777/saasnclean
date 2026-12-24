import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/password_field.dart';
import 'team_groups.dart';
import 'team_screen.dart';

/// What is wrong with a staff form (the server checks the same), or null
String? staffProblem({required String name, required String email, required String phone, required String password, required bool isNew, required bool storeOk}) {
  final n = name.trim();
  if (n.length < 2 || n.length > 100) return 'Enter a name (2 to 100 characters)';
  if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email.trim())) return 'Enter a valid email; it is their login';
  if (!RegExp(r'^[6-9]\d{9}$').hasMatch(phone)) return 'Enter a valid 10-digit mobile number';
  if (isNew && password.isEmpty) return 'Set a password for the new account';
  if (password.isNotEmpty && password.length < 8) return 'The password needs at least 8 characters';
  if (!storeOk) return 'Choose the store they work at';
  return null;
}

/// Add someone (at [storeId] when given), or edit [staff].
Future<void> editStaff(BuildContext context, WidgetRef ref, {Map<String, dynamic>? staff, String? storeId}) async {
  final isNew = staff == null;
  final was = str(asMap(staff?['location'])['id']);
  final List<Map<String, dynamic>> stores;
  try {
    // Someone may stay at a store that was switched off since, but nobody can be put there
    stores = [for (final l in await ref.read(storesProvider.future)) if (l['isActive'] == true || l['id'] == was) l];
  } catch (e) {
    if (context.mounted) toastError(context, e);
    return;
  }
  if (!context.mounted) return;

  bool offered(String? id) => stores.any((l) => l['id'] == id);
  var name = str(staff?['name']);
  var email = str(staff?['email']);
  var phone = mobileDigits(staff?['phone']);
  var password = '';
  var role = isNew ? 'counter_staff' : str(staff['role']);
  var active = staff?['isActive'] != false;
  String? store = isNew ? [storeId, ref.read(storeScopeProvider), for (final l in stores) str(l['id'])].where(offered).firstOrNull : was;

  await showFormSheet(
    context,
    title: isNew ? 'Add staff' : 'Edit ${staff['name']}',
    subtitle: 'They sign in to this app with this email and password.',
    action: isNew ? 'Add staff' : 'Save',
    problem: () => staffProblem(name: name, email: email, phone: phone, password: password, isNew: isNew, storeOk: offered(store)),
    fields: (c, set) => [
      AppField(label: 'Name *', initial: name, maxLength: 100, onChanged: (v) => name = v),
      AppField(label: 'Email (login) *', initial: email, kind: FieldKind.email, onChanged: (v) => email = v),
      AppField(label: 'Mobile *', initial: phone, kind: FieldKind.phone, prefix: '+91 ', onChanged: (v) => phone = v),
      PasswordField(
        label: isNew ? 'Password *' : 'New password',
        helper: isNew ? 'At least 8 characters. Share it with them in person.' : 'Leave blank to keep the current password (at least 8 characters if you change it).',
        onChanged: (v) => password = v,
      ),
      Labeled(
        'What they do *',
        Column(children: [
          for (final r in staffRoles.entries)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Semantics(
                selected: role == r.key,
                button: true,
                child: AppCard(
                  onTap: () => set(() => role = r.key),
                  color: role == r.key ? AppColors.blueTint : null,
                  borderColor: role == r.key ? AppColors.blue : AppColors.border,
                  padding: const EdgeInsets.all(12),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Icon(role == r.key ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded, size: 21, color: role == r.key ? AppColors.blue : AppColors.faint),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(r.value.$1, style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                        Text(r.value.$2, style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
                      ]),
                    ),
                  ]),
                ),
              ),
            ),
        ]),
      ),
      AppDropdown<String>(
        label: 'Store *',
        value: store,
        options: {for (final l in stores) str(l['id']): '${l['name']}${l['isActive'] == true ? '' : ' (inactive)'}'},
        onChanged: (v) => set(() => store = v),
      ),
      if (!isNew)
        SwitchRow(
          title: active ? 'Can sign in' : 'Switched off',
          subtitle: "Switched off: they can't sign in; their past actions stay in the order history.",
          value: active,
          onChanged: (v) => set(() => active = v),
        ),
    ],
    onSave: () async {
      final body = {
        'name': name.trim(),
        'email': email.trim().toLowerCase(),
        'phone': phone,
        'role': role,
        'locationId': store,
        if (password.isNotEmpty) 'password': password,
        if (!isNew) 'isActive': active,
      };
      final api = ref.read(apiProvider);
      isNew ? await api.post('/admin/staff', body) : await api.put('/admin/staff/${staff['id']}', body);
      ref.invalidate(staffProvider);
      final at = str(stores.firstWhere((l) => l['id'] == store)['name']);
      return isNew ? 'Added ${name.trim()} at $at' : 'Saved';
    },
  );
}
