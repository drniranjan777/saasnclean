import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../pos/bill_controller.dart' show loadPosConfig;
import '../pos/bill_math.dart' show byService, priceFor;
import '../schedule_pickup/pickup_rules.dart';
import 'garment_picture.dart';
import 'store_catalogue.dart';
import 'weight.dart';

/// Bill a bulk pickup [booking] once its clothes are counted. True when it was saved. The server prices the catalogue
/// items, and adds the pickup & delivery charge and the member discount.
Future<bool> billPickup(BuildContext context, Map<String, dynamic> booking) async => await showSheetWidget<bool>(context, _BillSheet(booking)) ?? false;

class _BillSheet extends ConsumerStatefulWidget {
  const _BillSheet(this.booking);
  final Map<String, dynamic> booking;

  @override
  ConsumerState<_BillSheet> createState() => _BillSheetState();
}

class _BillSheetState extends ConsumerState<_BillSheet> {
  late final _lines = [
    for (final i in asList(widget.booking['items']))
      BillLine(
        itemId: i['itemId'] as String?, serviceId: i['itemId'] == null ? null : i['serviceId'] as String?, service: str(i['serviceName']), name: str(i['name']), //
        price: toNum(i['kg']) > 0 && i['kgRate'] == null ? fromPaise(toPaise(toNum(i['price']) / toNum(i['kg']))) : toNum(i['kgRate'] ?? i['price']), quantity: toInt(i['quantity']), kg: toNum(i['kg']), pieces: toInt(i['pieces']), edited: toNum(i['kg']) > 0,
      ),
  ];
  bool _busy = false;
  String? _error;

  Future<void> _addItem() async {
    final i = await pickCatalogueItem(context, storeId: str(widget.booking['locationId']), title: 'Add an item');
    if (i == null || !mounted) return;
    Map<String, dynamic>? service;
    if (byService(i)) {
      service = await _chooseService(i);
      if (service == null || !mounted) return;
    }
    if (perKg(i)) {
      final rate = service == null ? toNum(i['price']) : priceFor(i, service)!;
      final w = await askWeight(context, name: str(i['name']), rate: rate);
      if (w == null || !mounted) return;
      return setState(() => _lines.add(BillLine(itemId: str(i['id']), serviceId: service?['id'] as String?, service: str(service?['name']), name: str(i['name']), price: w.rate, kg: w.kg, pieces: w.pieces, edited: toPaise(w.rate) != toPaise(rate))));
    }
    setState(() {
      final same = _lines.where((l) => l.itemId == i['id'] && (service == null || l.serviceId == service['id'])).firstOrNull;
      same == null
          ? _lines.add(BillLine(itemId: str(i['id']), serviceId: service?['id'] as String?, service: str(service?['name']), name: str(i['name']), price: service == null ? toNum(i['price']) : priceFor(i, service)!))
          : same.quantity++;
    });
  }

  /// The item costs something else with each service: which one is it for? Only those with a price.
  Future<Map<String, dynamic>?> _chooseService(Map<String, dynamic> i) async {
    try {
      final config = await loadPosConfig(ref.read(apiProvider), str(widget.booking['locationId']));
      if (!mounted) return null;
      final priced = [for (final s in asList(config['services'])) if (priceFor(i, s) != null) s];
      if (priced.isEmpty) {
        setState(() => _error = 'The price of ${i['name']} is not set yet. The owner sets it under More, Services.');
        return null;
      }
      setState(() => _error = null);
      return await showAppSheet<Map<String, dynamic>>(context, title: '${i['name']}: which service?', builder: (c, _) => [
        for (final s in priced)
          AppCard(
            onTap: () => Navigator.pop(c, s),
            child: Row(children: [
              Expanded(child: Text(str(s['name']), style: c.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
              Text(priceText(i, priceFor(i, s)), style: c.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            ]),
          ),
      ]);
    } catch (e) {
      if (mounted) setState(() => _error = ApiException.from(e).message);
      return null;
    }
  }

  Future<void> _addCustom() async {
    var name = '', price = '', qty = '1';
    await showFormSheet(
      context,
      title: 'Custom item',
      action: 'Add to bill',
      problem: () => name.trim().isEmpty || price.isEmpty || (int.tryParse(qty) ?? 0) < 1
          ? 'A custom item needs a name, a price and a quantity'
          : toNum(price) > 100000 || int.parse(qty) > 1000
              ? 'The price can be at most ${currencySymbol}1,00,000 and the quantity 1000'
              : null,
      fields: (c, set) => [
        AppField(label: 'Name', hint: 'e.g. Curtain (large)', maxLength: 120, onChanged: (v) => name = v),
        FieldRow([
          AppField(label: 'Price each', prefix: currencyPrefix, kind: FieldKind.number, onChanged: (v) => price = v),
          AppField(label: 'Quantity', initial: qty, kind: FieldKind.integer, maxLength: 4, onChanged: (v) => qty = v),
        ]),
      ],
      onSave: () async {
        setState(() => _lines.add(BillLine(name: name.trim(), price: toNum(price), quantity: int.parse(qty))));
        return null;
      },
    );
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = (await ref.read(apiProvider).put('/admin/bookings/${widget.booking['id']}/bill', {'items': [for (final l in _lines) l.json]})).map;
      if (!mounted) return;
      final fee = toNum(res['deliveryFee']);
      toast(context, 'Billed ${rupees(res['total'])}${fee > 0 ? ' (incl. ${rupees(fee)} pickup & delivery)' : ''}');
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = widget.booking;
    final pieces = _lines.fold(0, (n, l) => n + l.quantity);
    final total = _lines.fold(0, (n, l) => n + l.paise);
    return PopScope(
      canPop: !_busy,
      child: SheetFrame(
        title: 'Bill pickup #${b['orderNumber']}',
        subtitle: 'Add what was counted. Saving again replaces the bill until the order is paid.',
        footer: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded)),
          KeyValue(plural(pieces, 'piece'), rupees(fromPaise(total)), bold: true),
          const SizedBox(height: 6),
          BusyButton(label: 'Save bill', busy: _busy, onPressed: _lines.isEmpty ? null : _save),
        ]),
        children: [
          Banner2(
              '${str(b['customerName']).isEmpty ? 'Customer' : b['customerName']} · ${b['paymentMethod'] == 'cod' ? 'pays cash on delivery' : 'pays online in the app'}',
              tone: Tone.blue,
              icon: Icons.person_outline_rounded),
          FieldRow([
            FilledButton.icon(onPressed: _addItem, icon: const Icon(Icons.add_rounded, size: 19), label: const Text('Item')),
            OutlinedButton.icon(onPressed: _addCustom, icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Custom')),
          ]),
          if (_lines.isEmpty) Text('No items yet', textAlign: TextAlign.center, style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
          for (final l in _lines)
            Row(children: [
              GarmentPicture(name: l.name, size: 40),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(l.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                  Text('${l.kg > 0 ? weightText(l.kg, l.price, l.pieces) : '${rupees(l.price)} each'}${l.itemId == null ? ' · custom' : (l.service.isEmpty ? '' : ' · ${l.service}')} · ${rupees(fromPaise(l.paise))}', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                ]),
              ),
              if (l.kg > 0)
                TextButton(
                  onPressed: () async {
                    final w = await askWeight(context, name: l.name, rate: l.price, kg: l.kg, pieces: l.pieces, action: 'Done');
                    if (w == null || !mounted) return;
                    setState(() {
                      l.edited = l.edited || toPaise(w.rate) != toPaise(l.price);
                      l.price = w.rate;
                      l.kg = w.kg;
                      l.pieces = w.pieces;
                    });
                  },
                  child: Text(kgText(l.kg)),
                )
              else
                Stepper2(value: l.quantity, min: 1, max: 1000, onChanged: (v) => setState(() => l.quantity = v)),
              IconButton(tooltip: 'Remove ${l.name}', onPressed: () => setState(() => _lines.remove(l)), icon: const Icon(Icons.delete_outline_rounded, size: 20, color: AppColors.red)),
            ]),
          Text("The pickup & delivery charge (below the store's free amount) and any member discount are added when you save.",
              style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ],
      ),
    );
  }
}
