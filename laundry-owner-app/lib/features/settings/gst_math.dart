import '../../core/utils/format.dart';

/// GST on an amount in paise, split as the server does (laundry-backend/src/utils/money.js gstOn): the odd paisa
/// goes to CGST.
({int taxable, int tax, int cgst, int sgst, int total}) gstOn(int paise, double rate, {required bool inclusive}) {
  if (rate <= 0 || paise <= 0) return (taxable: paise, tax: 0, cgst: 0, sgst: 0, total: paise);
  final taxable = inclusive ? (paise * 100 / (100 + rate)).round() : paise;
  final tax = inclusive ? paise - taxable : (paise * rate / 100).round();
  final sgst = tax ~/ 2;
  return (taxable: taxable, tax: tax, cgst: tax - sgst, sgst: sgst, total: taxable + tax);
}

String? gstProblem({required String rate, required String gstin}) {
  final r = double.tryParse(rate.trim());
  if (r == null || r > 100) return taxText('Enter a GST rate between 0 and 100');
  if (storeTax.idDigits > 0) return gstin.isEmpty || RegExp('^\\d{${storeTax.idDigits}}\$').hasMatch(gstin) ? null : 'The ${storeTax.id} must be ${storeTax.idDigits} digits';
  if (gstin.isNotEmpty && gstin.length != 15) return 'A GSTIN has 15 characters (this one has ${gstin.length})';
  return null;
}
