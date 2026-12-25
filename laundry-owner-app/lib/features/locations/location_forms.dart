import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/store_scope.dart';
import '../../core/session/subscription.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// Store codes and invoice prefixes: 2-10 capital letters or digits
String cleanCode(String v) {
  final s = v.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
  return s.length > 10 ? s.substring(0, 10) : s;
}

class _CodeField extends StatefulWidget {
  const _CodeField({required this.label, required this.initial, required this.helper, required this.onChanged, this.hint});
  final String label;
  final String initial;
  final String helper;
  final String? hint;
  final ValueChanged<String> onChanged;

  @override
  State<_CodeField> createState() => _CodeFieldState();
}

class _CodeFieldState extends State<_CodeField> {
  late final _text = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AppField(
        label: widget.label,
        controller: _text,
        hint: widget.hint,
        helper: widget.helper,
        caps: true,
        onChanged: (v) {
          final clean = cleanCode(v);
          if (clean != v) _text.value = TextEditingValue(text: clean, selection: TextSelection.collapsed(offset: clean.length));
          widget.onChanged(clean);
        },
      );
}

// Not FieldKind.phone: a store may have a landline
Widget _phone(String initial, ValueChanged<String> onChanged) => Labeled(
      'Phone',
      TextFormField(
        initialValue: initial,
        onChanged: onChanged,
        keyboardType: TextInputType.phone,
        inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9+ \-]')), LengthLimitingTextInputFormatter(20)],
      ),
    );

Future<void> editStore(BuildContext context, WidgetRef ref, [Map<String, dynamic>? store]) async {
  final f = {for (final k in const ['name', 'code', 'invoicePrefix', 'addressLine', 'city', 'state', 'pincode', 'phone', 'email', 'gstin']) k: str(store?[k])};
  var order = '${toInt(store?['sortOrder'])}';
  var on = store?['isActive'] != false;
  AppField field(String key, String label, {String? hint, String? helper, FieldKind kind = FieldKind.text, int? max, bool caps = false}) =>
      AppField(label: label, hint: hint, helper: helper, kind: kind, maxLength: max, caps: caps, initial: f[key]!, onChanged: (v) => f[key] = v);

  final ok = await showFormSheet(
    context,
    title: store == null ? 'Add store' : 'Edit store',
    fields: (c, set) {
      final prefix = f['invoicePrefix']!.isNotEmpty ? f['invoicePrefix']! : (f['code']!.isNotEmpty ? f['code']! : 'KRM');
      return [
        field('name', 'Store name', hint: 'e.g. Bandra West'),
        FieldRow([
          _CodeField(label: 'Short code', hint: 'KRM', initial: f['code']!, helper: '2-10 letters or digits', onChanged: (v) => set(() => f['code'] = v)),
          _CodeField(label: 'Invoice prefix', hint: f['code']!.isEmpty ? 'Same as code' : f['code'], initial: f['invoicePrefix']!, helper: 'Bills: $prefix-00001', onChanged: (v) => set(() => f['invoicePrefix'] = v)),
        ]),
        field('addressLine', 'Address', hint: 'Shop no., street, landmark'),
        if (usesAreas) ...[
          field('pincode', 'Area', hint: 'Al Barsha', max: 60),
          AppDropdown<String>(
            label: 'Emirate',
            hint: 'Choose the emirate',
            value: f['city'],
            options: {if (f['city']!.isNotEmpty) f['city']!: f['city']!, for (final r in storeRegions) r: r},
            onChanged: (v) => set(() => f['city'] = f['state'] = v ?? ''),
          ),
          _phone(f['phone']!, (v) => f['phone'] = v),
        ] else ...[
          FieldRow([field('city', 'City'), field('state', 'State')]),
          FieldRow([field('pincode', 'Pincode', kind: FieldKind.integer, max: 6), _phone(f['phone']!, (v) => f['phone'] = v)]),
        ],
        field('email', 'Email', kind: FieldKind.email),
        field('gstin', storeTax.id, kind: storeTax.idDigits > 0 ? FieldKind.integer : FieldKind.text, max: 15, caps: true, helper: taxText('Blank uses the GSTIN in GST settings')),
        AppField(label: 'Place in the list', kind: FieldKind.integer, maxLength: 4, initial: order, onChanged: (v) => order = v),
        SwitchRow(title: 'Active', subtitle: 'Takes orders, and its staff can sign in', value: on, onChanged: (v) => set(() => on = v)),
        Banner2(usesAreas ? 'Online orders come to a store by area. Give this store its areas on the Areas page.' : 'Online orders come to a store by pincode. Give this store its pincodes on the Pincodes page.', tone: Tone.blue),
      ];
    },
    problem: () {
      if (f['name']!.trim().isEmpty || f['code']!.isEmpty) return 'Enter the store name and a short code';
      if (f['code']!.length < 2) return 'The short code needs at least 2 letters or digits';
      if (f['invoicePrefix']!.length == 1) return 'The invoice prefix needs at least 2 letters or digits';
      return null;
    },
    onSave: () async {
      final prefix = f['invoicePrefix']!.isEmpty ? f['code']! : f['invoicePrefix']!;
      final body = {...f, 'invoicePrefix': prefix, 'gstin': f['gstin']!.toUpperCase(), 'sortOrder': toInt(order), 'isActive': on};
      final api = ref.read(apiProvider);
      await (store == null ? api.post('/admin/locations', body) : api.put('/admin/locations/${store['id']}', body));
      return store == null ? 'Store added' : 'Store saved';
    },
  );
  if (ok && context.mounted) {
    ref.invalidate(storesProvider);
    unawaited(ref.read(subscriptionProvider.notifier).load()); // how many of the plan's stores are open
  }
}

Future<void> editManager(BuildContext context, WidgetRef ref,
    {required String storeId, required List<Map<String, dynamic>> stores, Map<String, dynamic>? manager}) async {
  final m = manager;
  var name = str(m?['name']), email = str(m?['email']), password = '', at = storeId;
  var phone = m == null ? '' : mobileDigits(m['phone']);
  var show = false;
  final ok = await showFormSheet(
    context,
    title: m == null ? 'Add branch manager' : 'Edit branch manager',
    subtitle: 'Signs in here and sees only their own store',
    fields: (c, set) => [
      AppField(label: 'Name', initial: name, onChanged: (v) => name = v),
      AppField(label: 'Email (to sign in)', kind: FieldKind.email, initial: email, onChanged: (v) => email = v),
      AppField(label: 'Phone', kind: FieldKind.phone, prefix: phonePrefix, initial: phone, onChanged: (v) => phone = v),
      Labeled(
        m == null ? 'Password' : 'New password',
        TextFormField(
          obscureText: !show,
          autocorrect: false,
          enableSuggestions: false,
          inputFormatters: [LengthLimitingTextInputFormatter(128)],
          onChanged: (v) => password = v,
          decoration: InputDecoration(
            helperText: m == null ? 'At least 8 characters' : 'Leave blank to keep the current password',
            suffixIcon: IconButton(
              tooltip: show ? 'Hide password' : 'Show password',
              onPressed: () => set(() => show = !show),
              icon: Icon(show ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: AppColors.muted),
            ),
          ),
        ),
      ),
      AppDropdown<String>(
        label: 'Store',
        value: at,
        enabled: m != null,
        options: {for (final s in stores) str(s['id']): str(s['name'])},
        onChanged: (v) => set(() => at = v ?? at),
      ),
      Text('Add counter and workshop staff on the Team page.', style: c.text.bodySmall?.copyWith(color: AppColors.muted)),
    ],
    problem: () {
      if (name.trim().isEmpty || email.trim().isEmpty) return 'Enter the name and email';
      if (mobileDigits(phone).isEmpty) return phoneNeeded('Enter a 10-digit mobile number');
      if (m == null && password.isEmpty) return 'Set a password for the new manager';
      if (password.isNotEmpty && password.length < 8) return 'The password needs at least 8 characters';
      return null;
    },
    onSave: () async {
      final api = ref.read(apiProvider);
      final body = {'name': name.trim(), 'email': email.trim(), 'phone': phone, if (password.isNotEmpty) 'password': password};
      await (m == null ? api.post('/admin/locations/$storeId/managers', body) : api.put('/admin/managers/${m['id']}', {...body, 'locationId': at}));
      return m == null ? 'Manager added' : 'Manager saved';
    },
  );
  if (ok && context.mounted) ref.invalidate(storesProvider);
}
