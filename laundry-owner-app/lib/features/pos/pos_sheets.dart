import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/garment_picture.dart';
import '../shared/weight.dart';
import 'bill_controller.dart';
import 'bill_math.dart';

/// Run a step of the bill and say it when it fails; true when it was done
Future<bool> tryPos(BuildContext context, Future<void> Function() fn) async {
  try {
    await fn();
    return true;
  } catch (e) {
    if (context.mounted) e is PosFailure ? toast(context, e.message, error: true) : toastError(context, e);
    return false;
  }
}

// ---- Customer ----
final _customersProvider = FutureProvider.autoDispose.family<List<Map<String, dynamic>>, ({String storeId, String q})>((ref, a) async =>
    (await ref.watch(apiProvider).get('/admin/pos/customers', query: {'search': a.q, 'locationId': a.storeId}, storeId: a.storeId)).list);

Future<void> chooseCustomer(BuildContext context, String storeId) => showSheetWidget<void>(context, _CustomerSheet(storeId));

/// Type a phone number or name: known customers show up to pick, else the same entry becomes a new customer.
class _CustomerSheet extends ConsumerStatefulWidget {
  const _CustomerSheet(this.storeId);
  final String storeId;

  @override
  ConsumerState<_CustomerSheet> createState() => _CustomerSheetState();
}

class _CustomerSheetState extends ConsumerState<_CustomerSheet> {
  late final _phone = TextEditingController(text: ref.read(billProvider).phone);
  late final _name = TextEditingController(text: ref.read(billProvider).name);
  String _q = '';
  String? _error;

  @override
  void dispose() {
    _phone.dispose();
    _name.dispose();
    super.dispose();
  }

  void _use(String name, String phone, String? userId) {
    ref.read(billProvider.notifier).edit((b) => b.copyWith(name: name, phone: phone, userId: () => userId));
    Navigator.pop(context);
  }

  void _done() {
    final phone = mobileDigits(_phone.text), name = _name.text.trim();
    if (!isCounterPhone(phone)) return setState(() => _error = phoneNeeded('Enter a 10-digit phone number.'));
    if (name.isEmpty) return setState(() => _error = "Enter the customer's name.");
    final b = ref.read(billProvider);
    _use(name, phone, b.phone == phone ? b.userId : null);
  }

  @override
  Widget build(BuildContext context) {
    final found = _q.length < 3 ? null : ref.watch(_customersProvider((storeId: widget.storeId, q: _q)));
    final rows = found?.value ?? const [];
    return SheetFrame(
      title: 'Customer',
      footer: FilledButton(onPressed: _done, child: const Text('Use this customer')),
      children: [
        SearchBox(hint: 'Find by phone or name', autofocus: _phone.text.isEmpty, onChanged: (v) => setState(() {
          _q = v.trim();
          final digits = v.replaceAll(RegExp(r'\D'), '');
          digits.length >= 5 ? _phone.text = mobileDigits(v) : (digits.isEmpty && v.trim().isNotEmpty ? _name.text = v.trim() : null);
        })),
        if (found != null && found.isLoading && !found.hasValue) const LinearProgressIndicator(minHeight: 3),
        if (found != null && found.hasError) const Banner2("Couldn't look up customers. You can still enter the details below.", tone: Tone.amber),
        if (rows.isNotEmpty)
          Column(children: [
            for (final c in rows.take(6))
              InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => _use(str(c['name']), mobileDigits(c['phone']), c['userId'] as String?),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(children: [
                    Avatar(str(c['name']), size: 42),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(str(c['name']).isEmpty ? 'Customer' : str(c['name']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                        Text('${formatPhone(c['phone'])}${toInt(c['orders']) > 0 ? ' · ${plural(toInt(c['orders']), 'order')}' : ''}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                      ]),
                    ),
                    if (c['source'] == 'app') const Pill('App', tone: Tone.blue),
                    const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
                  ]),
                ),
              ),
            const Divider(),
          ])
        else if (found != null && found.hasValue)
          Text('New customer: fill in the details.', style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
        AppField(label: 'Phone', controller: _phone, kind: FieldKind.phone, hint: storePhone.example.isEmpty ? '10-digit number' : storePhone.example),
        AppField(label: 'Name', controller: _name, hint: 'Customer name', maxLength: 120, onSubmitted: (_) => _done()),
        if (_error != null) Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded),
      ],
    );
  }
}

// ---- Garments ----
/// Add an item a few at a time, and mark it as a favourite
Future<void> addSeveral(BuildContext context, WidgetRef ref, Map<String, dynamic> item, {required double price, required String service, required void Function(int n) onAdd}) {
  var n = 2;
  return showAppSheet<void>(
    context,
    title: str(item['name']),
    subtitle: '$service · ${rupees(price)} each',
    builder: (c, set) => [
      Center(child: GarmentPicture(name: str(item['name']), imageUrl: item['imageUrl'], size: 96)),
      Center(child: Stepper2(value: n, min: 1, max: maxCopies, onChanged: (v) => set(() => n = v))),
      Wrap(alignment: WrapAlignment.center, spacing: 8, children: [for (final q in const [3, 5, 10, 20]) ActionChip(label: Text('$q'), onPressed: () => set(() => n = q))]),
      FavouriteRow(str(item['id'])),
    ],
    footer: (c, set) => FilledButton(
      onPressed: () {
        Navigator.pop(c);
        onAdd(n);
      },
      child: Text('Add $n · ${rupees(price * n)}'),
    ),
  );
}

class FavouriteRow extends ConsumerWidget {
  const FavouriteRow(this.itemId, {super.key});
  final String itemId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SwitchRow(
        title: 'Favourite',
        subtitle: 'Favourites are the first list on this screen',
        value: ref.watch(favouritesProvider).value?.contains(itemId) ?? false,
        onChanged: (_) async {
          try {
            await ref.read(favouritesProvider.notifier).toggle(itemId);
          } catch (e) {
            if (context.mounted) toastError(context, e);
          }
        },
      );
}

Future<void> addCustomGarment(BuildContext context, void Function(String name, double price, int n) onAdd) {
  var name = '', price = '', n = 1;
  return showFormSheet(
    context,
    title: 'Custom item',
    subtitle: "For something that isn't in the catalogue",
    action: 'Add to bill',
    problem: () => name.trim().isEmpty ? 'Enter a name.' : (double.tryParse(price) == null || toNum(price) > maxPrice ? 'Enter a price.' : null),
    fields: (c, set) => [
      AppField(label: 'Name', hint: 'e.g. Embroidered shawl', autofocus: true, maxLength: 120, onChanged: (v) => name = v),
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(child: AppField(label: 'Price each', kind: FieldKind.number, prefix: currencyPrefix, onChanged: (v) => price = v)),
        const SizedBox(width: 12),
        Stepper2(value: n, min: 1, max: maxCopies, onChanged: (v) => set(() => n = v)),
      ]),
    ],
    onSave: () async {
      onAdd(name.trim(), toNum(price), n);
      return null;
    },
  );
}

/// Price, service, colour, size and note of garments that are alike (all of them, or one)
Future<void> editGarments(BuildContext context, WidgetRef ref, Garment g, int alike, {required List<Map<String, dynamic>> services, required Map<String, dynamic>? item}) {
  String typed(double v) => v == 0 ? '' : (v == v.roundToDouble() ? '${v.toInt()}' : v.toStringAsFixed(2));
  // By weight, also an item that became one priced per kg while the bill was on hold
  final weighed = g.kg > 0 || perKg(item);
  final price = TextEditingController(text: typed(weighed ? g.kgRate ?? g.price : g.price));
  final kg = TextEditingController(text: g.kg > 0 ? kgNumber(g.kg) : ''), pieces = TextEditingController(text: typedPieces(g.pieces));
  int amount() => weighed ? weightPaise(kg.text, price.text) : toPaise(price.text);
  var discount = typed(g.discount), color = g.color, size = g.size, remarks = g.remarks, service = g.serviceId ?? '', one = false, edited = g.priceEdited;
  final colours = garmentColours.contains(color) || color.isEmpty ? garmentColours : [color, ...garmentColours];
  final sizes = garmentSizes.contains(size) || size.isEmpty ? garmentSizes : [size, ...garmentSizes];
  Widget chips(List<String> options, String value, ValueChanged<String> onPick) => Wrap(spacing: 7, runSpacing: 2, children: [
        for (final o in options) ChoiceChip(label: Text(o), selected: o == value, onSelected: (_) => onPick(o == value ? '' : o)),
      ]);
  return showFormSheet(
    context,
    title: g.name,
    subtitle: alike > 1 ? '$alike pieces alike' : null,
    action: 'Done',
    problem: () => (weighed ? weightProblem(kg.text, price.text, maxPrice) : (toNum(price.text) > maxPrice || price.text.trim().isEmpty ? 'Enter a price.' : null)) ??
        (toPaise(discount) > amount() ? 'The discount is more than the price.' : null),
    fields: (c, set) => [
      if (alike > 1) Segmented<bool>(value: one, options: {false: 'All $alike', true: 'Only one'}, onChanged: (v) => set(() => one = v)),
      if (services.isNotEmpty)
        AppDropdown<String>(
          label: 'Service',
          value: services.any((s) => s['id'] == service) ? service : null,
          hint: 'Choose a service',
          options: {for (final s in services) if (item == null || priceFor(item, s) != null) str(s['id']): str(s['name'])},
          onChanged: (v) => set(() {
            service = v ?? service;
            // That service's price, unless the price was set by hand
            final p = item == null || edited ? null : priceFor(item, services.where((s) => s['id'] == service).firstOrNull);
            if (p != null) price.text = typed(p);
          }),
        ),
      if (weighed) WeightFields(kg: kg, rate: price, pieces: pieces, onChanged: () => set(() => edited = edited || toPaise(price.text) != toPaise(g.kgRate ?? g.price))),
      FieldRow([
        if (!weighed) AppField(label: 'Price', controller: price, kind: FieldKind.number, prefix: currencyPrefix, onChanged: (_) => edited = true),
        AppField(label: 'Discount', initial: discount, kind: FieldKind.number, prefix: currencyPrefix, hint: '0', onChanged: (v) => discount = v),
      ]),
      Labeled('Colour', chips(colours, color, (v) => set(() => color = v))),
      Labeled('Size', chips(sizes, size, (v) => set(() => size = v))),
      AppField(label: 'Note (stain, damage…)', initial: remarks, maxLength: 255, onChanged: (v) => remarks = v),
    ],
    onSave: () async {
      ref.read(billProvider.notifier).updateKind(
            g.kind,
            (x) {
              final y = x.copyWith(serviceId: service.isEmpty ? null : service, price: toNum(price.text), discount: toNum(discount), color: color, size: size, remarks: remarks.trim(), priceEdited: edited);
              return weighed ? y.weighed(toNum(kg.text), toNum(price.text), toInt(pieces.text)) : y;
            },
            onlyOne: one,
          );
      return null;
    },
  );
}

// ---- Bills on hold ----
Future<String?> pickHeldBill(BuildContext context, String storeId) => showSheetWidget<String>(context, _HeldSheet(storeId));

class _HeldSheet extends ConsumerWidget {
  const _HeldSheet(this.storeId);
  final String storeId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(heldBillsProvider(storeId));
    final mine = ref.watch(billProvider.select((b) => b.draft?.id));
    final rows = [for (final r in v.value ?? const <Map<String, dynamic>>[]) if (r['id'] != mine) r];
    return SheetFrame(title: 'Bills on hold', subtitle: 'Tap a bill to carry on with it', children: [
      if (v.hasError && !v.hasValue)
        Banner2(ApiException.from(v.error!).message, tone: Tone.red, action: 'Try again', onAction: () => ref.invalidate(heldBillsProvider(storeId)))
      else if (!v.hasValue)
        const SizedBox(height: 120, child: Center(child: CircularProgressIndicator()))
      else if (rows.isEmpty)
        const EmptyState(icon: Icons.pause_circle_outline_rounded, title: 'No bills on hold', message: 'Put a bill on hold to serve the next customer.')
      else
        for (final r in rows)
          AppCard(
            padding: const EdgeInsets.all(12),
            onTap: () => Navigator.pop(context, str(r['id'])),
            child: Row(children: [
              const IconTile(Icons.receipt_long_rounded, tone: Tone.orange, size: 42),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('#${r['orderNumber']} · ${str(r['customerName']).isEmpty ? (str(r['customerPhone']).isEmpty ? 'No customer yet' : formatPhone(r['customerPhone'])) : r['customerName']}',
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                  Text(
                    [plural(toInt(r['garmentCount']), 'garment'), timeAgo(r['heldAt'] ?? r['updatedAt']), str(asMap(r['updatedBy'])['name'])].where((s) => s.isNotEmpty).join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: context.text.bodySmall?.copyWith(color: AppColors.muted),
                  ),
                  if (r['status'] == 'open') const Padding(padding: EdgeInsets.only(top: 4), child: Pill('Open on another screen', tone: Tone.amber)),
                ]),
              ),
              const SizedBox(width: 8),
              Text(rupees(r['total']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            ]),
          ),
    ]);
  }
}
