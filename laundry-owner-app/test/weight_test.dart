import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/orders/order_logic.dart';
import 'package:laundry_owner/features/pos/bill_math.dart';
import 'package:laundry_owner/features/schedule_pickup/pickup_rules.dart';
import 'package:laundry_owner/features/shared/weight.dart';

void main() {
  test('the amount of a weight, as the server works it out', () {
    expect(weightPaise(1.2, 60), 7200);
    expect(weightPaise('2.5', '4.75'), 1188);
    expect(weightPaise(0.125, 9.99), 125);
    expect(kgText('2.500'), '2.5 kg');
    expect(kgText(10), '10 kg');
    expect(weightText(1.25, 60), '1.25 kg × ₹60');
    expect(weightText(1.25, 60, 9), '1.25 kg (9 pcs) × ₹60');
    expect(weightProblem('', '60', 100000), 'Enter the weight in kg.');
    expect(weightProblem('1001', '60', 100000), isNotNull);
    expect(weightProblem('1.2', '', 100000), 'Enter the price of 1 kg.');
    expect(weightProblem('1.2', '60', 100000), isNull);
  });

  test('a bill keeps the weight, on hold and when it is saved', () {
    final a = const Garment(key: 1, itemId: 'w', name: 'Clothes', price: 0).weighed(2.5, 60, 9), b = a.copyWith(key: 2);
    expect(a.price, 150);
    expect(a.kind == b.kind, isFalse); // two bags are two rows
    final bill = Bill(garments: [a, const Garment(key: 3, name: 'Shirt', price: 40.5)], name: 'Z', phone: '9000000001');
    final kept = draftBill(bill)['garments'] as List;
    expect(kept[0], containsPair('kg', 2.5));
    expect(kept[0], containsPair('kgRate', 60.0));
    expect(kept[0], containsPair('pieces', 9));
    expect((kept[1] as Map).containsKey('kg'), isFalse);
    final again = billFromDraft({'id': 'd', 'bill': draftBill(bill)});
    expect((again.garments[0].kg, again.garments[0].kgRate, again.garments[0].price), (2.5, 60.0, 150.0));
    final sent = orderPayload(bill, billTotals(bill, const {}))['garments'] as List;
    expect(sent[0], containsPair('kg', 2.5));
    expect(sent[0], containsPair('pieces', 9));
    expect(again.garments[0].pieces, 9);
    expect(billTotals(bill, const {}).total, 19050);
  });

  test('a pickup line by weight, and the order it makes', () {
    final l = BillLine(itemId: 'w', name: 'Clothes', price: 60, kg: 1.2);
    expect(l.paise, 7200);
    expect(l.json, {'itemId': 'w', 'quantity': 1, 'kg': 1.2});
    expect((BillLine(itemId: 'w', name: 'Clothes', price: 60, kg: 1.2)..pieces = 9).json['pieces'], 9);
    expect(itemsText({'items': [{'name': 'Clothes', 'quantity': 1, 'kg': '1.200'}, {'name': 'Shirt', 'quantity': 2}]}), '1.2 kg Clothes, 2 × Shirt');
  });

  testWidgets('typing 2.5 in the weight box', (t) async {
    t.view..physicalSize = const Size(360, 760)..devicePixelRatio = 1;
    addTearDown(t.view.reset);
    ({double kg, double rate, int pieces})? got;
    await t.pumpWidget(MaterialApp(
      theme: AppTheme.light(useGoogleFonts: false),
      home: Builder(builder: (c) => TextButton(onPressed: () async => got = await askWeight(c, name: 'Clothes', rate: 60), child: const Text('open'))),
    ));
    await t.tap(find.text('open'));
    await t.pumpAndSettle();
    await t.tap(find.text('Add to bill'));
    await t.pumpAndSettle();
    expect(find.text('Enter the weight in kg.'), findsOneWidget);
    await t.enterText(find.byType(TextFormField).first, '2.5');
    await t.pumpAndSettle();
    expect(find.text('2.5 kg × ₹60 = ₹150'), findsOneWidget);
    await t.enterText(find.byType(TextFormField).at(2), '9');
    await t.tap(find.text('Add to bill'));
    await t.pumpAndSettle();
    expect(got, (kg: 2.5, rate: 60.0, pieces: 9));
    expect(t.takeException(), isNull);
  });
}
