import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../business/business_rules.dart' show trimNum;
import 'settings_logic.dart';

/// A sample invoice or tag drawn from the unsaved settings, and the server's exact page to open or print elsewhere.
class PreviewSheet extends ConsumerStatefulWidget {
  const PreviewSheet({super.key, required this.form, required this.storeName, this.locationId});
  final Map<String, dynamic> form;
  final String storeName;
  final String? locationId;

  @override
  ConsumerState<PreviewSheet> createState() => _PreviewSheetState();
}

class _PreviewSheetState extends ConsumerState<PreviewSheet> {
  String _kind = 'invoice';
  bool _busy = false;

  Future<void> _share(BuildContext button) async {
    setState(() => _busy = true);
    final box = button.findRenderObject() as RenderBox?;
    final origin = box == null ? null : box.localToGlobal(Offset.zero) & box.size;
    try {
      final res = await ref.read(apiProvider).post('/admin/invoice-settings/preview', {'kind': _kind, 'settings': widget.form, 'locationId': ?widget.locationId});
      final name = 'sample-$_kind.html';
      await SharePlus.instance.share(ShareParams(
        files: [XFile.fromData(utf8.encode(str(res.map['html'])), mimeType: 'text/html', name: name)],
        fileNameOverrides: [name],
        sharePositionOrigin: origin,
      ));
    } on ApiException catch (e) {
      if (mounted) toastError(context, e);
    } catch (_) {
      if (mounted) toast(context, "Couldn't share the page", error: true);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => SheetFrame(
        title: 'Preview',
        subtitle: 'Sample order, with your unsaved changes',
        footer: Builder(builder: (c) => BusyButton(label: 'Share the exact page to print', icon: Icons.ios_share_rounded, busy: _busy, onPressed: () => _share(c))),
        children: [
          Segmented(value: _kind, options: const {'invoice': 'Invoice', 'tags': 'Tags'}, onChanged: (v) => setState(() => _kind = v)),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: AppColors.slateTint, borderRadius: BorderRadius.circular(14)),
            child: _kind == 'invoice' ? _Invoice(widget.form, widget.storeName) : _Tags(widget.form),
          ),
          Text('A sketch of what is printed. The exact page opens in a browser, where you can make a test print.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
        ],
      );
}

String _day(Map<String, dynamic> f, String day) => switch (f['dateFormat']) {
      'DD/MM/YYYY' => day.split('-').reversed.join('/'),
      'YYYY-MM-DD' => day,
      _ => formatDate(day),
    };

class _Invoice extends StatelessWidget {
  const _Invoice(this.f, this.store);
  final Map<String, dynamic> f;
  final String store;

  @override
  Widget build(BuildContext context) {
    final show = asMap(f['show']);
    bool on(String k) => show[k] == true;
    String s(String k) => str(f[k]).trim();
    const ink = Color(0xFF1F2430);
    final p = (context.text.bodySmall ?? const TextStyle()).copyWith(color: ink, fontSize: 11, height: 1.4);
    final b = p.copyWith(fontWeight: FontWeight.w800);
    final narrow = s('paperSize').endsWith('mm');
    Widget image(String k, double h) => mediaUrl(f['${k}Url']) == null
        ? const SizedBox.shrink()
        : Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Image.network(mediaUrl(f['${k}Url'])!, height: h, fit: BoxFit.contain, errorBuilder: (_, _, _) => const SizedBox.shrink()));
    Widget line(String a, String v, {bool bold = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 1.5),
          child: Row(children: [Expanded(child: Text(a, style: bold ? b : p)), Text(v, style: bold ? b : p)]),
        );
    Widget item(int n, String about, String price, {String name = 'Shirt', String service = 'Dry Cleaning'}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('$n.  ', style: p),
            Expanded(child: Text([name, if (on('serviceType')) service, if (on('garmentDetails') && about.isNotEmpty) about].join(' · '), style: p)),
            const SizedBox(width: 8),
            Text(price, style: p),
          ]),
        );
    const rule = Divider(height: 14, color: Color(0xFFB9C0CE));
    final today = istToday();
    final total = 180 + 180 * storeTax.rate / 100; // of the sample below, with a single tax

    return Center(
      child: Container(
        constraints: BoxConstraints(maxWidth: narrow ? 250 : 460),
        padding: EdgeInsets.all(narrow ? 12 : 16),
        color: Colors.white,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (on('logo')) image('logo', 44),
          Text(s('companyName'), textAlign: TextAlign.center, style: b.copyWith(fontSize: 16)),
          for (final x in [s('legalName'), store, s('address').isEmpty ? 'The store\'s address' : s('address'), [s('phone'), s('email'), s('website')].where((x) => x.isNotEmpty).join(' · ')])
            if (x.isNotEmpty) Text(x, textAlign: TextAlign.center, style: p),
          Text('${storeTax.id} ${s('gstin').isEmpty ? (storeTax.idDigits > 0 ? '100123456700003' : '29ABCDE1234F1Z5') : s('gstin')}', textAlign: TextAlign.center, style: p),
          if (s('header').isNotEmpty) Text(s('header'), textAlign: TextAlign.center, style: p.copyWith(fontStyle: FontStyle.italic)),
          rule,
          Text(s('invoiceTitle'), textAlign: TextAlign.center, style: b.copyWith(fontSize: 13)),
          line('Invoice INV-00042', _day(f, today)),
          if (on('orderSource')) line('Order 0042', 'Store counter'),
          if (on('deliveryDate')) line('Delivery', _day(f, addDays(today, 2))),
          const SizedBox(height: 4),
          Text('Sample Customer', style: b),
          if (on('customerPhone')) Text(usesAreas ? '50XXXXX21' : '98XXXXXX21', style: p),
          if (on('customerAddress')) Text(usesAreas ? 'Villa 4, Al Barsha, Dubai' : 'Flat 4B, Green Residency, Bengaluru 560034', style: p),
          rule,
          item(1, 'White · Raymond', '${currencySymbol}50'),
          item(2, 'Blue', '${currencySymbol}60'),
          item(3, '2.5 kg × ${currencySymbol}32', '${currencySymbol}80', name: 'Clothes (9 clothes)', service: 'Wash & Fold'),
          rule,
          line('Subtotal', '${currencySymbol}190'),
          if (on('discount')) line('Discount', '−${currencySymbol}10'),
          if (storeTax.split) ...[
            line('CGST 9%', '${currencySymbol}16.20'),
            line('SGST 9%', '${currencySymbol}16.20'),
            line('Round off', '${currencySymbol}0.60'),
          ] else
            line('${storeTax.name} ${trimNum(storeTax.rate)}%', rupees(180 * storeTax.rate / 100, exact: true)),
          line('Total', storeTax.split ? '${currencySymbol}213' : rupees(total, exact: true), bold: true),
          if (on('paymentHistory')) line('Paid by UPI', '${currencySymbol}100'),
          if (on('balance')) line('Balance due', storeTax.split ? '${currencySymbol}113' : rupees(total - 100, exact: true), bold: true),
          if (on('paymentQr') && mediaUrl(f['paymentQrUrl']) != null) ...[
            const SizedBox(height: 10),
            Text(storeTax.split ? 'Scan to pay via UPI' : 'Scan to pay', textAlign: TextAlign.center, style: b),
            image('paymentQr', 96),
            if (s('paymentId').isNotEmpty) Text(s('paymentId'), textAlign: TextAlign.center, style: p),
          ],
          if (on('signature') || on('seal')) Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [if (on('seal')) image('seal', 40) else const SizedBox(), if (on('signature')) image('signature', 34)]),
          if (s('instructions').isNotEmpty) Text(s('instructions'), style: p),
          if (on('terms') && s('terms').isNotEmpty) Text(s('terms'), style: p.copyWith(fontSize: 9.5, color: AppColors.slate)),
          if (on('thankYou') && s('thankYou').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(s('thankYou'), textAlign: TextAlign.center, style: b)),
          if (s('footer').isNotEmpty) Text(s('footer'), textAlign: TextAlign.center, style: p),
        ]),
      ),
    );
  }
}

class _Tags extends StatelessWidget {
  const _Tags(this.f);
  final Map<String, dynamic> f;

  @override
  Widget build(BuildContext context) {
    final tag = asMap(f['tag']);
    final p = (context.text.bodySmall ?? const TextStyle()).copyWith(color: const Color(0xFF1F2430), fontSize: 11, height: 1.35);
    final b = p.copyWith(fontWeight: FontWeight.w800);
    final due = addDays(istToday(), 2).split('-').reversed.join('/');
    return Column(children: [
      for (var i = 1; i <= 2; i++)
        Container(
          width: 250,
          margin: EdgeInsets.only(top: i == 1 ? 0 : 10),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [Expanded(child: Text(str(getPath(f, 'companyName')).toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: b)), Text(' $i/2', style: b)]),
            const SizedBox(height: 5),
            const Center(child: _Bars()),
            const SizedBox(height: 4),
            Text(tagNumber(tag, i), textAlign: TextAlign.center, style: b),
            Text('Shirt · Dry Cleaning', style: p),
            if (tag['showDeliveryDate'] == true) Text('Due $due', style: p),
            if (tag['showCustomerRef'] == true) Text('Ref ••4321', style: p),
            if (tag['showRemarks'] == true && i == 2) Text('Collar stain', style: p),
          ]),
        ),
    ]);
  }
}

/// The tag number format filled in for a sample order
String tagNumber(Map<String, dynamic> tag, int seq) => str(tag['format'])
    .replaceAll('{BRAND}', str(tag['brand']).toUpperCase())
    .replaceAll('{BRANCH}', 'MAIN')
    .replaceAll('{ORDER}', '0042')
    .replaceAll('{SEQ}', '$seq'.padLeft(3, '0'));

/// A stand-in barcode
class _Bars extends StatelessWidget {
  const _Bars();

  @override
  Widget build(BuildContext context) => SizedBox(
        height: 28,
        width: 150,
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final (i, w) in '211232113122131221321123112231'.split('').indexed) Expanded(flex: int.parse(w), child: ColoredBox(color: i.isEven ? Colors.black : Colors.white)),
        ]),
      );
}
