import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/features/catalogue/catalogue_data.dart';
import 'package:laundry_owner/features/catalogue/cloth_icons.dart';
import 'package:laundry_owner/features/catalogue/price_list_page.dart';
import 'package:laundry_owner/features/invoice_settings/preview_sheet.dart';
import 'package:laundry_owner/features/invoice_settings/settings_logic.dart';
import 'package:laundry_owner/features/locations/location_forms.dart';
import 'package:laundry_owner/features/reports/report_charts.dart';
import 'package:laundry_owner/features/reports/report_math.dart';

void main() {
  group('report dates', () {
    ({String from, String to}) range(String key, String today) {
      final p = reportPresets(openRange: true, today: today).firstWhere((p) => p.key == key);
      return (from: p.from, to: p.to);
    }

    test('presets', () {
      expect(range('all', '2026-12-24'), (from: '', to: ''));
      expect(range('7d', '2026-12-24'), (from: '2026-12-18', to: '2026-12-24'));
      expect(range('lastMonth', '2026-01-31'), (from: '2025-12-01', to: '2025-12-31'));
      expect(range('fy', '2026-03-31'), (from: '2025-04-01', to: '2026-03-31'));
      expect(range('lastFy', '2026-04-01'), (from: '2025-04-01', to: '2026-03-31'));
      expect(reportPresets(today: '2026-12-24').any((p) => p.key == 'all'), isFalse);
    });

    test('custom ranges and their text', () {
      expect(rangeProblem('', '2026-12-01'), isNotNull);
      expect(rangeProblem('2026-12-02', '2026-12-01', today: '2026-12-24'), contains('after'));
      expect(rangeProblem('2026-12-01', '2026-12-25', today: '2026-12-24'), contains('today'));
      expect(rangeProblem('2023-12-25', '2026-12-24', today: '2026-12-24'), isNull); // exactly 1096 days
      expect(rangeProblem('2023-12-24', '2026-12-24', today: '2026-12-24'), contains('3 years'));
      expect(rangeText('2026-12-01', '2026-12-20'), '1 Dec – 20 Dec 2026');
      expect(rangeText('2025-04-01', '2026-03-31'), '1 Apr 2025 – 31 Mar 2026');
      expect(rangeText('', ''), 'All dates');
    });
  });

  test('figures', () {
    expect(formatValue('1234.5', 'money'), '₹1,234.50');
    expect(formatValue(123456, 'count'), '1,23,456');
    expect(formatValue(82.25, 'percent'), '82.3%');
    expect(formatValue(null, 'money'), '—');
    expect([hoursText(0.4), hoursText(5.5), hoursText(52), hoursText(71.8)], ['< 1 h', '5.5 h', '2 d 4 h', '3 d']);
    expect([shortValue(950, 'money'), shortValue(12500, 'money'), shortValue(340000, 'count'), shortValue(-20000, 'money')], ['₹950', '₹12.5K', '3.4L', '-₹20K']);
  });

  test('chart ticks and folding', () {
    expect(niceStep(700), 200);
    expect(niceStep(3, whole: true), 1);
    expect(niceStep(0), 1);
    final c = ReportChartData({
      'title': 'Modes',
      'kind': 'pie',
      'format': 'money',
      'data': [for (var i = 1; i <= 10; i++) {'label': 'M$i', 'value': i}],
    });
    expect(c.rows.length, 8);
    expect(c.rows.last, {'label': 'Other', 'value': 6.0}); // 1 + 2 + 3
    expect(c.total, 55);
  });

  test('table rows', () {
    final cols = [
      {'key': 'label', 'format': 'text'},
      {'key': 'orders', 'format': 'count'},
      {'key': 'netSales', 'format': 'money'},
      {'key': 'due', 'format': 'money'},
    ];
    expect(headlineColumn(cols)!['key'], 'netSales');
    expect(headlineColumn([cols.first]), isNull);
    expect(isEmptyPeriod({'bucket': '2026-12-01', 'orders': 0, 'netSales': 0, 'due': 0}, cols), isTrue);
    expect(isEmptyPeriod({'bucket': '2026-12-01', 'orders': 1, 'netSales': 0, 'due': 0}, cols), isFalse);
    expect(isEmptyPeriod({'label': 'Counter', 'orders': 0}, cols), isFalse); // a name, not a period
  });

  test('csv', () {
    final csv = toCsv({
      'columns': [
        {'key': 'no', 'label': 'Order', 'format': 'text'},
        {'key': 'who', 'label': 'Customer', 'format': 'text'},
        {'key': 'phone', 'label': 'Phone', 'format': 'phone'},
        {'key': 'at', 'label': 'When', 'format': 'datetime'},
        {'key': 'late', 'label': 'Late by', 'format': 'hours'},
        {'key': 'total', 'label': 'Total', 'format': 'money'},
      ],
      'rows': [
        {'no': '0012', 'who': '=HYPERLINK("x")', 'phone': '+91 98765 43210', 'at': '2026-12-23T18:45:00.000Z', 'late': 2.5, 'total': 1200},
      ],
      'totals': {'no': null, 'total': '1200.00'},
    });
    expect(csv, '\uFEFF"Order","Customer","Phone","When","Late by (hours)","Total"\r\n'
        '"=""0012""","\'=HYPERLINK(""x"")","9876543210","2026-12-24 00:15","2.5","1200.00"\r\n'
        '"Total","","","","","1200.00"\r\n');
    expect(
        csvFilename({'key': 'sales', 'filters': {'locationId': 'x', 'storeName': 'Main Store', 'from': '2026-12-01', 'to': '2026-12-24'}}, {'key': 'byPeriod'}),
        'laundry-store-sales-by-period-main-store-2026-12-01_2026-12-24.csv');
    expect(csvFilename({'key': 'dues', 'filters': {}}, {'key': 'orders'}), 'laundry-store-dues-orders-all-stores-all-dates.csv');
  });

  test('item payload', () {
    Map<String, dynamic> make({String old = '', Map<String, dynamic>? was}) => itemPayload(
        categoryId: 'c', subCategoryId: '', name: ' Saree ', brand: '', price: '250', oldPrice: old, discount: '', colors: 'Red, , Blue', sizes: '', icon: '', addOn: false, limited: true, was: was);
    final p = make();
    expect(p['name'], 'Saree');
    expect(p['subCategoryId'], isNull);
    expect(p['colors'], ['Red', 'Blue']);
    expect(p['sizes'], isNull);
    expect(p['originalPrice'], isNull);
    expect(make(old: '300')['originalPrice'], 300);
    expect(make(was: {'originalPrice': '300.00'})['originalPrice'], 250); // emptied: never shown crossed out
    expect(wasPrice({'price': '250.00', 'originalPrice': '250.00'}), isNull);
  });

  test('price edits', () {
    final e = PriceEdit({'itemId': 'i', 'price': 45.5, 'isAvailable': true});
    expect(e.price, '45.50');
    expect(e.changed, isFalse);
    e.price = '45.5';
    expect(e.changed, isFalse);
    e.price = '';
    expect(e.changed, isTrue);
    expect(e.payload, {'itemId': 'i', 'price': null, 'isAvailable': true});
    expect(PriceEdit({'price': 0}).price, '0');
  });

  test('icons: every drawing parses, names guess like the dashboard', () {
    for (final i in clothIcons) {
      expect((i.icon == null) != (i.art == null), isTrue, reason: i.key);
    }
    expect(clothIcons.map((i) => i.key).toSet().length, clothIcons.length);
    expect([iconKeyForName('T-Shirt'), iconKeyForName('Door Curtain'), iconKeyForName('King Bedsheet'), iconKeyForName('Xyz')], ['tshirt', 'door-curtain', 'double-bed', null]);
    expect(iconFor(name: 'Xyz', categoryIcon: 'bed').key, 'bed');
  });

  testWidgets('icon drawings paint', (t) async {
    await t.pumpWidget(Directionality(textDirection: TextDirection.ltr, child: Wrap(children: [for (final i in clothIcons) ClothTile(i)])));
    expect(t.takeException(), isNull);
  });

  testWidgets('chart axis figures are never cut short, also with large text', (t) async {
    for (final scale in [1.0, 1.4]) {
      await t.pumpWidget(MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(size: const Size(360, 700), textScaler: TextScaler.linear(scale)),
          child: Scaffold(
            body: SingleChildScrollView(
              child: ReportChart(const {
                'title': 'Net sales', 'kind': 'bar', 'format': 'money',
                'data': [{'bucket': '2026-12-23', 'label': '23 Dec', 'value': 5200}, {'bucket': '2026-12-24', 'label': '24 Dec', 'value': 5900}],
              }),
            ),
          ),
        ),
      ));
      final label = t.renderObject<RenderParagraph>(find.descendant(of: find.text('₹6,000'), matching: find.byType(RichText)));
      expect(label.size.width, greaterThanOrEqualTo(label.getMaxIntrinsicWidth(double.infinity)));
      expect(t.takeException(), isNull);
    }
  });

  test('invoice settings', () {
    final base = {'copies': 1, 'tag': {'brand': 'NCL', 'format': '{ORDER}-{SEQ}', 'offsetXmm': 0}};
    final form = setPath(setPath(base, 'tag.offsetXmm', 0.5), 'copies', 2);
    expect(getPath(base, 'tag.offsetXmm'), 0); // a copy
    expect(diffSettings(form, base), {'copies': 2, 'tag': {'offsetXmm': 0.5}});
    expect(diffSettings(base, base), isEmpty);
    expect(mergeSettings(base, diffSettings(form, base)), form);
    expect(settingsProblem(form), isNull);
    expect(settingsProblem(setPath(form, 'tag.format', '{ORDER}')), contains('{SEQ}'));
    expect(settingsProblem(setPath(form, 'tag.brand', ' ')), isNotNull);
    expect(tagNumber({'brand': 'tls', 'format': '{BRAND}-{BRANCH}-{ORDER}-{SEQ}'}, 2), 'TLS-MAIN-0042-002');
  });

  test('uploads are recognised by their bytes', () {
    expect(imageDataUrl([0x89, 0x50, 0x4E, 0x47, 1]), startsWith('data:image/png;base64,'));
    expect(imageDataUrl([0xFF, 0xD8, 0xFF]), startsWith('data:image/jpeg;base64,'));
    expect(imageDataUrl([1, 2, 3]), isNull);
  });

  test('store codes', () => expect([cleanCode('kr-m 1'), cleanCode('abcdefghijkl')], ['KRM1', 'ABCDEFGHIJ']));
}
