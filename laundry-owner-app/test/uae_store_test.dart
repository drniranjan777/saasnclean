import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/utils/format.dart';
import 'package:laundry_owner/features/business/business_rules.dart';
import 'package:laundry_owner/features/orders/order_logic.dart';
import 'package:laundry_owner/features/settings/gst_math.dart';
import 'package:laundry_owner/features/team/staff_sheet.dart';

/// As GET /admin/store-subscription sends it for a store with STORE_COUNTRY=AE
const _uae = <String, dynamic>{
  'code': 'AE', 'symbol': 'AED ', 'utcOffset': '+04:00',
  'phone': {'dial': '971', 'digits': 9, 'mobile': r'5\d{8}', 'trunk': '0', 'example': '50 123 4567', 'groups': [2, 3, 4]},
  'tax': {'name': 'VAT', 'id': 'TRN', 'rate': 5, 'split': false, 'idDigits': 15},
  'regions': ['Abu Dhabi', 'Dubai', 'Sharjah'],
};

String? _staff(String phone) => staffProblem(name: 'Omar', email: 'omar@uae.test', phone: phone, password: 'long-enough', isNew: true, storeOk: true);
String? _area(String area, String city) => pincodeProblem(pincode: area, city: city, storeId: 'a', days: '2', minOrder: '99');

void main() {
  tearDown(() => useCountry({'symbol': '₹', 'utcOffset': '+05:30'}));

  test('phones, tax and areas of a UAE store', () {
    useCountry(_uae);
    for (final typed in ['501234567', '0501234567', '+971 50 123 4567', '00971501234567', '971501234567']) {
      expect(mobileDigits(typed), '501234567', reason: typed);
      expect(phoneBox(typed), '501234567', reason: typed);
    }
    expect(formatPhone('501234567'), '+971 50 123 4567');
    expect(formatPhone('+971 4 123 4567'), '+971 4 123 4567'); // a landline stays as written
    expect((phonePrefix, isCounterPhone('501234567'), isCounterPhone('9876543210')), ('+971 ', true, false));
    expect(whatsappLink({'customerPhone': '501234567', 'orderNumber': '0001'}, 'Al Barsha'), startsWith('https://wa.me/971501234567?'));
    expect((_staff('501234567'), _staff('9876543210')), (null, 'Enter a valid mobile number, like 50 123 4567'));

    expect(taxText('Blank uses the GSTIN in GST settings'), 'Blank uses the TRN in VAT settings');
    expect(gstProblem(rate: '5', gstin: '100123456700003'), null);
    expect(gstProblem(rate: '5', gstin: '29ABCDE1234F1ZP'), 'The TRN must be 15 digits');

    expect((_area('Al Barsha', 'Dubai'), _area('', 'Dubai'), _area('Al Barsha', '')), (null, 'Enter the name of the area', 'Choose the emirate'));
  });

  test('India stays as it was, also after a UAE store and with an older server', () {
    useCountry(_uae);
    useCountry({'code': 'IN', 'symbol': '₹', 'utcOffset': '+05:30'});
    expect(formatPhone('+91 98765 43210'), '+91 98765 43210');
    expect((mobileDigits('09876543210'), phonePrefix, usesAreas), ('9876543210', '+91 ', false));
    expect(taxText('GSTIN in GST settings'), 'GSTIN in GST settings');
    expect((_staff('501234567'), _staff('9876543210')), ('Enter a valid 10-digit mobile number', null));
    expect((_area('Al Barsha', 'Dubai'), _area('560001', 'Bangalore')), ('The pincode must have 6 digits', null));
    expect(gstProblem(rate: '18', gstin: '29ABCDE1234F1ZP'), null);
  });
}
