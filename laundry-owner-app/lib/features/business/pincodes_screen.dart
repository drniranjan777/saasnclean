import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';
import 'business_widgets.dart';

/// Every pincode of every store, switched-off ones too
final pincodesProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/admin/pincodes')).list);

/// Where we pick up and deliver, and which store serves each pincode.
class PincodesScreen extends ConsumerStatefulWidget {
  const PincodesScreen({super.key});

  @override
  ConsumerState<PincodesScreen> createState() => _PincodesScreenState();
}

String get _one => usesAreas ? 'area' : 'pincode';
String get _oneCapital => usesAreas ? 'Area' : 'Pincode';

class _PincodesScreenState extends ConsumerState<PincodesScreen> {
  String _query = '';
  AreaFilter _filter = AreaFilter.all;
  final _switching = <String>{};

  Future<void> _edit([Map<String, dynamic>? area]) async {
    var pincode = str(area?['pincode']);
    var city = str(area?['city']);
    var state = str(area?['state']);
    var name = str(area?['area']);
    var days = area == null ? '2' : str(area['deliveryDays']);
    var minOrder = area == null ? '99' : trimNum(area['minimumOrder']);
    var storeId = area == null ? (ref.read(storeScopeProvider) ?? '') : str(area['locationId']);
    final api = ref.read(apiProvider);
    List<Map<String, dynamic>> stores;
    try {
      stores = await ref.read(storesProvider.future);
    } catch (e) {
      if (mounted) toastError(context, e);
      return;
    }
    if (!mounted) return;
    final saved = await showFormSheet(
      context,
      title: area == null ? 'New $_one' : 'Edit $_one',
      subtitle: 'Online orders from this $_one go to the store you choose and use its prices.',
      action: area == null ? 'Add $_one' : 'Save changes',
      problem: () => pincodeProblem(pincode: pincode, city: city, storeId: storeId, days: days, minOrder: minOrder),
      fields: (c, set) => [
        if (usesAreas) ...[
          AppField(label: 'Area', hint: 'Al Barsha', initial: pincode, maxLength: 60, enabled: area == null, onChanged: (v) => pincode = v),
          AppDropdown<String>(
            label: 'Emirate',
            hint: 'Choose the emirate',
            value: city,
            options: {if (city.isNotEmpty) city: city, for (final r in storeRegions) r: r},
            onChanged: (v) => set(() => city = state = v ?? ''),
          ),
        ] else ...[
          AppField(label: 'Pincode', hint: '560001', initial: pincode, kind: FieldKind.integer, maxLength: 6, enabled: area == null, onChanged: (v) => pincode = v),
          AppField(label: 'Area name', hint: 'Indiranagar', initial: name, maxLength: 255, onChanged: (v) => name = v),
          FieldRow([
            AppField(label: 'City', hint: 'Bangalore', initial: city, maxLength: 255, onChanged: (v) => city = v),
            AppField(label: 'State', hint: 'Karnataka', initial: state, maxLength: 255, onChanged: (v) => state = v),
          ]),
        ],
        FieldRow([
          AppField(label: 'Delivery days', hint: '2', initial: days, kind: FieldKind.integer, maxLength: 3, onChanged: (v) => days = v),
          AppField(label: 'Minimum order', prefix: currencyPrefix, hint: '99', initial: minOrder, kind: FieldKind.number, onChanged: (v) => minOrder = v),
        ]),
        AppDropdown<String>(
          label: 'Served by store',
          hint: 'Choose a store',
          value: storeId,
          options: {for (final s in stores) str(s['id']): '${str(s['name'])}${s['isActive'] == false ? ' (inactive)' : ''}'},
          onChanged: (v) => set(() => storeId = v ?? ''),
        ),
      ],
      onSave: () async {
        final body = {
          'pincode': pincode.trim(),
          'city': city.trim(),
          'state': state.trim(),
          'area': usesAreas ? pincode.trim() : name.trim(),
          'deliveryDays': days.isEmpty ? 2 : int.parse(days),
          'minimumOrder': minOrder.isEmpty ? 99 : toNum(minOrder),
          'locationId': storeId,
        };
        area == null ? await api.post('/admin/pincodes', body) : await api.put('/admin/pincodes/${area['id']}', body);
        return area == null ? '$_oneCapital added' : '$_oneCapital updated';
      },
    );
    if (saved && mounted) ref.invalidate(pincodesProvider);
  }

  Future<void> _switch(Map<String, dynamic> a, bool on) async {
    final id = str(a['id']);
    if (!_switching.add(id)) return;
    setState(() {});
    try {
      await ref.read(apiProvider).put('/admin/pincodes/$id', {
        for (final k in const ['pincode', 'city', 'state', 'area', 'deliveryDays', 'minimumOrder', 'locationId']) k: a[k],
        'isActive': on,
      });
      if (!mounted) return;
      ref.invalidate(pincodesProvider);
      await ref.read(pincodesProvider.future);
      if (mounted) toast(context, '${str(a['pincode'])} is ${on ? 'on' : 'off'}');
    } catch (e) {
      if (mounted) toastError(context, e);
    } finally {
      _switching.remove(id);
      if (mounted) setState(() {});
    }
  }

  Future<void> _delete(Map<String, dynamic> a) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete ${str(a['pincode'])}?',
      message: "Customers there won't be able to book a pickup. To stop for a while, switch it off instead.",
      done: '$_oneCapital deleted',
      run: () => ref.read(apiProvider).delete('/admin/pincodes/${a['id']}'),
    );
    if (gone && mounted) ref.invalidate(pincodesProvider);
  }

  @override
  Widget build(BuildContext context) {
    final scope = ref.watch(storeScopeProvider);
    final stores = {for (final s in ref.watch(storesProvider).value ?? const <Map<String, dynamic>>[]) s['id']: str(s['name'])};
    return Scaffold(
      appBar: AppBar(title: const Text('Serviceable areas')),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'add-pincode',
        onPressed: _edit,
        icon: const Icon(Icons.add_rounded),
        label: Text('Add $_one'),
      ),
      body: AsyncBody(
        value: ref.watch(pincodesProvider),
        onRefresh: () => ref.refresh(pincodesProvider.future),
        data: (all) {
          final mine = filterAreas(all, storeId: scope);
          int n(AreaFilter f) => filterAreas(mine, filter: f).length;
          final shown = filterAreas(mine, query: _query, filter: _filter);
          return PageList(padding: pagePad.copyWith(bottom: 96), gap: 10, children: [
            SearchBox(hint: usesAreas ? 'Search area or emirate' : 'Search pincode, area or city', initial: _query, onChanged: (q) => setState(() => _query = q)),
            ChipRow(
              value: _filter,
              options: {
                AreaFilter.all: 'All ${mine.length}',
                AreaFilter.unassigned: 'No store ${n(AreaFilter.unassigned)}',
                AreaFilter.off: 'Off ${n(AreaFilter.off)}',
              },
              onChanged: (f) => setState(() => _filter = f),
            ),
            if (shown.isEmpty)
              mine.isEmpty
                  ? EmptyState(icon: Icons.pin_drop_outlined, title: 'No areas yet', message: 'Add the ${_one}s where you pick up and deliver.')
                  : EmptyState(icon: Icons.search_off_rounded, title: 'Nothing found', message: usesAreas ? 'Try another area or filter.' : 'Try another pincode, area or filter.'),
            for (final a in shown) _card(a, stores),
          ]);
        },
      ),
    );
  }

  Widget _card(Map<String, dynamic> a, Map<Object?, String> stores) {
    final on = a['isActive'] != false;
    final store = stores[a['locationId']];
    final place = [str(a['city']), if (!usesAreas) str(a['state'])].where((x) => x.isNotEmpty).join(', ');
    final busy = _switching.contains(str(a['id']));
    return AppCard(
      key: ValueKey(a['id']),
      onTap: () => _edit(a),
      color: on ? null : const Color(0xFFFAFBFD),
      padding: const EdgeInsets.fromLTRB(14, 8, 2, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Text.rich(
              TextSpan(children: [
                TextSpan(text: str(a['pincode']), style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: 0.5, color: on ? AppColors.navy : AppColors.muted)),
                if (str(a['area']).isNotEmpty && !usesAreas) TextSpan(text: '  ${str(a['area'])}', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
              ]),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: context.text.titleMedium?.copyWith(color: on ? AppColors.text : AppColors.muted),
            ),
          ),
          Semantics(label: 'Serve ${str(a['pincode'])}', child: Switch(value: on, onChanged: busy ? null : (v) => _switch(a, v))),
          EditMenu(onEdit: () => _edit(a), onDelete: () => _delete(a)),
        ]),
        Padding(
          padding: const EdgeInsets.only(right: 12),
          child: Text('$place · ${plural(toInt(a['deliveryDays']), 'day')} · from ${rupees(a['minimumOrder'])}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ),
        const SizedBox(height: 8),
        Padding(
          padding: const EdgeInsets.only(right: 12),
          child: Wrap(spacing: 6, runSpacing: 6, children: [
            a['locationId'] == null ? const Pill('No store yet', tone: Tone.orange, icon: Icons.warning_amber_rounded) : Pill(store ?? 'Store', tone: Tone.blue, icon: Icons.storefront_rounded),
            if (!on) const Pill('Off'),
          ]),
        ),
      ]),
    );
  }
}
