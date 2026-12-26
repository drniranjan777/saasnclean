import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

// Clothes billed by weight. The price of an item marked "per kg" is for 1 kg; the counter enters the weight. The amount
// is worked out in whole grams and paise, the same way as the server and the dashboard do.

const maxKg = 1000;

bool perKg(Map<String, dynamic>? item) => item?['perKg'] == true;

int _grams(Object? kg) => (toNum(kg) * 1000).round();

/// What [kg] cost at [rate] for 1 kg, in paise
int weightPaise(Object? kg, Object? rate) => (_grams(kg) * toPaise(rate) / 1000).round();

/// 2.5 → "2.5", 3.0 → "3", 1.250 → "1.25"
String kgNumber(Object? kg) => (_grams(kg) / 1000).toStringAsFixed(3).replaceFirst(RegExp(r'\.?0+$'), '');
String kgText(Object? kg) => '${kgNumber(kg)} kg';

/// "2.5 kg × ₹60", or only the weight when its price was set by hand
/// With the clothes in it when they were counted: "2.5 kg (9 pcs) × ₹60"
String weightText(Object? kg, Object? rate, [Object? pieces]) => rate == null ? '${kgText(kg)}${piecesText(pieces)}' : '${kgText(kg)}${piecesText(pieces)} × ${rupees(rate)}';
String piecesText(Object? pieces) => toInt(pieces) > 0 ? ' (${toInt(pieces)} pcs)' : '';

/// "₹60 / kg" of an item priced per kg, else "₹60"
String priceText(Map<String, dynamic>? item, Object? price) => '${rupees(price)}${perKg(item) ? ' / kg' : ''}';

String? weightProblem(String kg, String rate, int maxPrice) => _grams(kg) < 1
    ? 'Enter the weight in kg.'
    : _grams(kg) > maxKg * 1000
        ? 'The weight can be at most $maxKg kg.'
        : double.tryParse(rate) == null
            ? 'Enter the price of 1 kg.'
            : weightPaise(kg, rate) > maxPrice * 100
                ? 'The price is too high.'
                : null;

/// Weight and price per kg side by side, how many clothes are in it, and the amount they make below
class WeightFields extends StatelessWidget {
  const WeightFields({super.key, required this.kg, required this.rate, required this.pieces, required this.onChanged, this.autofocus = false});
  final TextEditingController kg, rate, pieces;
  final VoidCallback onChanged;
  final bool autofocus;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        FieldRow([
          AppField(label: 'Weight (kg)', controller: kg, kind: FieldKind.weight, hint: 'e.g. 2.5', autofocus: autofocus, onChanged: (_) => onChanged()),
          AppField(label: 'Price per kg', controller: rate, kind: FieldKind.number, prefix: currencyPrefix, onChanged: (_) => onChanged()),
        ]),
        const SizedBox(height: 12),
        AppField(label: 'Number of clothes (optional)', controller: pieces, kind: FieldKind.integer, maxLength: 3, hint: 'e.g. 9', onChanged: (_) => onChanged()),
        const SizedBox(height: 10),
        Text(
          _grams(kg.text) < 1 ? 'The amount is worked out from the weight.' : '${weightText(kg.text, rate.text)} = ${rupees(fromPaise(weightPaise(kg.text, rate.text)))}',
          style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy),
        ),
      ]);
}

/// How heavy are they? null when it was closed. [more]: shown below the fields.
Future<({double kg, double rate, int pieces})?> askWeight(BuildContext context, {required String name, required Object? rate, Object? kg, Object? pieces, String action = 'Add to bill', List<Widget> more = const []}) async {
  final w = TextEditingController(text: _grams(kg) == 0 ? '' : kgNumber(kg)), r = TextEditingController(text: _typed(rate)), p = TextEditingController(text: typedPieces(pieces));
  final ok = await showFormSheet(
    context,
    title: name,
    subtitle: 'Billed by weight',
    action: action,
    problem: () => weightProblem(w.text, r.text, 100000),
    fields: (c, set) => [WeightFields(kg: w, rate: r, pieces: p, autofocus: true, onChanged: () => set(() {})), ...more],
    onSave: () async => null,
  );
  return ok ? (kg: _grams(w.text) / 1000, rate: fromPaise(toPaise(r.text)), pieces: toInt(p.text)) : null;
}

String typedPieces(Object? n) => toInt(n) > 0 ? '${toInt(n)}' : '';

String _typed(Object? v) => toPaise(v) == 0 ? '' : (toPaise(v) % 100 == 0 ? '${toPaise(v) ~/ 100}' : toNum(v).toStringAsFixed(2));
