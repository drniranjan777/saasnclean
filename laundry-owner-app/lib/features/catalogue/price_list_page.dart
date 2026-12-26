import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/weight.dart';

/// Editable price of one item: '' = no price of its own.
class PriceEdit {
  PriceEdit(this.row)
      : price = row['price'] == null ? '' : plainPrice(row['price']),
        available = row['isAvailable'] != false;

  final Map<String, dynamic> row; // { itemId, name, category, basePrice, price, isAvailable, isActive? }
  String price;
  bool available;

  bool get changed => available != (row['isAvailable'] != false) || !samePrice(price, row['price']);
  bool get byService => row['servicePricesOnly'] == true; // blank means not set, not the catalogue's price
  Map<String, dynamic> get payload => {'itemId': row['itemId'], 'price': price.isEmpty ? null : toNum(price), 'isAvailable': available};
}

/// 120 → "120", 45.5 → "45.50"
String plainPrice(Object? v) {
  final p = toPaise(v);
  return p % 100 == 0 ? '${p ~/ 100}' : (p / 100).toStringAsFixed(2);
}

/// Typed text ('' = none) against a saved price (null = none)
bool samePrice(String typed, Object? saved) => saved == null ? typed.isEmpty : typed.isNotEmpty && toPaise(typed) == toPaise(saved);

/// Narrow ₹ box whose hint is the price used when it is left blank.
class PriceBox extends StatelessWidget {
  const PriceBox({super.key, required this.label, required this.initial, required this.usual, required this.onChanged, this.enabled = true});
  final String label;
  final String initial;
  final Object? usual;
  final ValueChanged<String> onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 104,
        child: Semantics(
          label: label,
          child: TextFormField(
            initialValue: initial,
            enabled: enabled,
            onChanged: onChanged,
            textAlign: TextAlign.right,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}'))],
            style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
            decoration: InputDecoration(prefixText: currencyPrefix, hintText: str(usual).isEmpty ? null : plainPrice(usual), fillColor: enabled ? Colors.white : AppColors.bg),
          ),
        ),
      );
}

/// Every catalogue item with a price of its own for one service or one store. Only the changed rows are saved.
class PriceListPage extends StatefulWidget {
  const PriceListPage({super.key, required this.title, required this.help, required this.load, required this.save});
  final String title;
  final String help;
  final Future<List<Map<String, dynamic>>> Function() load;

  /// Returns the message to show
  final Future<String> Function(List<Map<String, dynamic>> prices) save;

  @override
  State<PriceListPage> createState() => _PriceListPageState();
}

class _PriceListPageState extends State<PriceListPage> {
  List<PriceEdit>? _rows;
  Object? _error;
  String _q = '';
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final rows = await widget.load();
      if (mounted) setState(() => _rows = [for (final r in rows) PriceEdit(r)]);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _save(List<PriceEdit> changed) async {
    setState(() => _busy = true);
    try {
      final message = await widget.save([for (final r in changed) r.payload]);
      if (!mounted) return;
      toast(context, message);
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      toastError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = _rows;
    final changed = [for (final r in rows ?? const <PriceEdit>[]) if (r.changed) r];
    final q = _q.toLowerCase();
    final shown = [for (final r in rows ?? const <PriceEdit>[]) if ('${r.row['name']} ${str(r.row['category'])}'.toLowerCase().contains(q)) r];
    return PopScope(
      canPop: changed.isEmpty && !_busy,
      onPopInvokedWithResult: (done, _) async {
        if (done || _busy) return;
        final leave = await confirm(context, title: 'Leave without saving?', message: '${plural(changed.length, 'price change')} will be lost.', action: 'Leave', danger: true);
        if (!leave || !context.mounted) return;
        setState(() => _rows = const []);
        WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? Navigator.pop(this.context) : null);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(widget.title)),
        body: rows == null
            ? (_error == null
                ? const SkeletonList(height: 72, count: 8)
                : Center(child: EmptyState(icon: Icons.cloud_off_rounded, title: "Couldn't load the prices", message: ApiException.from(_error!).message, action: 'Try again', onAction: _load)))
            : PageList(gap: 10, children: [
                Text(widget.help, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                SearchBox(hint: 'Search items', initial: _q, onChanged: (v) => setState(() => _q = v)),
                if (shown.isEmpty) const EmptyState(icon: Icons.search_off_rounded, title: 'No items found'),
                for (final r in shown) _row(context, r),
              ]),
        bottomNavigationBar: rows == null
            ? null
            : SaveBar(
                note: changed.isEmpty ? 'Nothing changed yet' : plural(changed.length, 'unsaved change'),
                label: 'Save prices',
                busy: _busy,
                onSave: changed.isEmpty ? null : () => _save(changed),
              ),
      ),
    );
  }

  Widget _row(BuildContext context, PriceEdit r) {
    final t = context.text;
    final name = str(r.row['name']);
    return AppCard(
      key: ValueKey(r.row['itemId']),
      padding: const EdgeInsets.fromLTRB(14, 8, 6, 8),
      borderColor: r.changed ? AppColors.blue : null,
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: r.available ? AppColors.text : AppColors.muted)),
            Text(
              [if (!r.available) 'Not offered' else if (r.byService && r.price.isEmpty) 'Price not set', if (!r.byService) '${priceText(r.row, r.row['basePrice'])} in catalogue' else if (perKg(r.row)) 'per kg' else if (str(r.row['category']).isNotEmpty) str(r.row['category']), if (r.row['isActive'] == false) 'hidden in the catalogue'].join(' · '),
              style: t.bodySmall?.copyWith(color: AppColors.muted),
            ),
          ]),
        ),
        const SizedBox(width: 8),
        PriceBox(label: 'Price of $name', initial: r.price, usual: r.byService ? null : r.row['basePrice'], enabled: r.available, onChanged: (v) => setState(() => r.price = v == '.' ? '' : v)),
        Semantics(label: '$name offered', child: Switch(value: r.available, onChanged: (v) => setState(() => r.available = v))),
      ]),
    );
  }
}

/// The save button that stays at the bottom of a page, with a word on what is unsaved.
class SaveBar extends StatelessWidget {
  const SaveBar({super.key, required this.note, required this.label, required this.onSave, this.busy = false});
  final String note;
  final String label;
  final VoidCallback? onSave;
  final bool busy;

  @override
  Widget build(BuildContext context) => Padding(
        // The page's bottom bar isn't lifted by the keyboard on its own
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: DecoratedBox(
          decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: AppColors.border))),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
              child: Row(children: [
                Expanded(child: Text(note, style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600))),
                const SizedBox(width: 12),
                BusyButton(label: label, busy: busy, onPressed: onSave),
              ]),
            ),
          ),
        ),
      );
}
