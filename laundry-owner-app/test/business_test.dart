import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/business/business_rules.dart';
import 'package:laundry_owner/features/business/promo_codes_screen.dart';
import 'package:laundry_owner/features/business/subscriptions_screen.dart';
import 'package:laundry_owner/features/business/wallet_packages_screen.dart';
import 'package:laundry_owner/features/business/wallet_credits_screen.dart';
import 'package:laundry_owner/features/business/wallet_history.dart';
import 'package:laundry_owner/features/settings/content_screen.dart';
import 'package:laundry_owner/features/settings/gst_math.dart';
import 'package:laundry_owner/features/settings/gst_screen.dart';

const _promo = {
  'code': 'NEWYEAR25LONGCODE', 'title': 'New Year Sale', 'description': '25% off', 'discountType': 'percentage', 'discountValue': '25.00', 'maxDiscount': '200.00',
  'minOrderAmount': '499.00', 'usageLimit': 200, 'usagePerUser': 1, 'usedCount': 12, 'isNewUserOnly': true, 'isActive': true, 'daysRemaining': 3, //
  'validFrom': '2026-12-01T00:00:00Z', 'validUntil': '2099-01-10T00:00:00Z',
};

/// Knows one customer; credits get no answer.
class _FakeApi implements Api {
  int sent = 0;

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async => ApiResult(
      path == '/admin/users'
          ? {'users': [{'id': 'u1', 'name': 'Priya Patel', 'phone': '9876543211'}]}
          : {'stats': {'walletBalance': 250}},
      '');

  @override
  Future<ApiResult> post(String path, [Object? body, String? storeId]) async {
    sent++;
    await Future<void>.delayed(const Duration(milliseconds: 50));
    throw ApiException('no answer');
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

class _History extends CreditHistory {
  @override
  Future<CreditPage> build() async => (
        rows: [
          {'id': '1', 'userName': 'Venkataraman Subramanian', 'userPhone': '9876543210', 'type': 'debit', 'amount': 123456.5, 'description': 'Admin Debit: Credited twice by mistake', 'createdAt': '2026-12-23T18:43:58Z'}
        ],
        total: 5
      );
}

void main() {
  test('wallet amounts and unknown outcomes', () {
    expect(walletProblem(amount: '0', reason: 'x'), isNotNull);
    expect(walletProblem(amount: '10', reason: ' '), isNotNull);
    expect(walletProblem(amount: '100.01', reason: 'x', debit: true, balance: 100), contains('₹100'));
    expect(walletProblem(amount: '100', reason: 'x', debit: true, balance: 100), isNull);
    expect(outcomeUnknown(ApiException('x')), isTrue);
    expect(outcomeUnknown(ApiException('x', status: 504)), isTrue);
    expect(outcomeUnknown(ApiException('x', status: 400)), isFalse);
    expect(outcomeUnknown(ApiException('x', status: 500)), isFalse); // the server rolled back
  });

  test('packages', () {
    expect(bonusPercent('500.00', '600.00'), 20);
    expect(packageProblem('A', '100', '99.99'), isNotNull);
    expect(packageProblem('A', '100', '100'), isNull);
  });

  test('promo status', () {
    final now = DateTime.utc(2026, 12, 24);
    PromoStatus s(Map<String, dynamic> more) => promoStatus({'validFrom': '2026-12-01T00:00:00Z', 'validUntil': '2027-01-01T00:00:00Z', 'isActive': true, ...more}, now);
    expect(s({}), PromoStatus.active);
    expect(s({'isActive': false}), PromoStatus.off);
    expect(s({'validUntil': '2026-12-24T00:00:00Z'}), PromoStatus.expired);
    expect(s({'validFrom': '2026-12-25T00:00:00Z'}), PromoStatus.scheduled);
    expect(s({'usageLimit': 5, 'usedCount': 5}), PromoStatus.usedUp);
  });

  test('promo body', () {
    final f = {
      'code': 'summer', 'title': 'T', 'description': '', 'discountType': 'flat', 'discountValue': '50', 'maxDiscount': '20', //
      'minOrderAmount': '', 'validDays': '15', 'usageLimit': '', 'usagePerUser': '',
    };
    final made = promoBody(f, newUsersOnly: false);
    expect([made['code'], made['maxDiscount'], made['usageLimit'], made['usagePerUser'], made['validDays']], ['SUMMER', null, null, 1, '15']);
    expect(made.containsKey('validUntil'), isFalse);
    expect(promoBody(f, newUsersOnly: false, untilDay: '').containsKey('validUntil'), isFalse);
    expect(promoBody(f, newUsersOnly: false, untilDay: '2027-01-10')['validUntil'], '2027-01-10T18:29:59.000Z');
  });

  test('pincodes of a store include the unassigned ones', () {
    final all = [
      {'pincode': '560001', 'area': 'MG Road', 'locationId': 'a', 'isActive': false},
      {'pincode': '560034', 'area': 'Koramangala', 'locationId': 'b'},
      {'pincode': '400001', 'area': 'Fort', 'locationId': null},
    ];
    List<Object?> pins(List<Map<String, dynamic>> l) => [for (final a in l) a['pincode']];
    expect(pins(filterAreas(all, storeId: 'a')), ['560001', '400001']);
    expect(pins(filterAreas(all, query: 'KORA')), ['560034']);
    expect(pins(filterAreas(all, filter: AreaFilter.off)), ['560001']);
    expect(pins(filterAreas(all, filter: AreaFilter.unassigned)), ['400001']);
  });

  test('gst matches the server', () {
    expect(gstOn(100000, 18, inclusive: false), (taxable: 100000, tax: 18000, cgst: 9000, sgst: 9000, total: 118000));
    expect(gstOn(100000, 18, inclusive: true), (taxable: 84746, tax: 15254, cgst: 7627, sgst: 7627, total: 100000));
    expect(gstOn(101, 5, inclusive: false), (taxable: 101, tax: 5, cgst: 3, sgst: 2, total: 106));
  });

  // Small phone, large text: nothing may overflow
  Future<void> show(WidgetTester tester, Widget screen, [Api? api]) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        if (api != null) apiProvider.overrideWithValue(api),
        promoCodesProvider.overrideWith((ref) async => [_promo]),
        walletPackagesProvider.overrideWith((ref) async => [
              {'id': '1', 'name': 'Festive Saver for big families', 'payAmount': '125000.00', 'creditAmount': '140000.50', 'description': 'Our best value'},
              {'id': '2', 'name': 'Plain', 'payAmount': '100', 'creditAmount': '100', 'description': null},
            ]),
        plansProvider.overrideWith((ref) async => [
              {'id': '1', 'name': 'Family Yearly', 'price': '4999.00', 'durationType': 'year', 'freeDelivery': true, 'discountPercent': '20.00', 'trialDays': 7, 'description': 'All year', 'features': ['Free delivery on all orders']},
            ]),
        faqsProvider.overrideWith((ref) async => [
              {'id': '1', 'question': 'Do you wash curtains and blankets?', 'answer': 'Yes.', 'category': 'Services'},
            ]),
        gstSettingsProvider.overrideWith((ref) async => {'gstRate': '18.00', 'gstType': 'exclusive', 'isEnabled': true, 'updated_at': 'x'}),
        creditHistoryProvider.overrideWith(_History.new),
      ],
      child: MaterialApp(
        theme: AppTheme.light(useGoogleFonts: false),
        builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: const TextScaler.linear(1.3)), child: w!),
        home: screen,
      ),
    ));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  }

  testWidgets('promo: card and edit sheet', (t) async {
    await show(t, const PromoCodesScreen());
    expect(find.text('25%'), findsOneWidget);
    await t.tap(find.text('New Year Sale'));
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
    // Changing the type must not mix up the fields' text
    await t.ensureVisible(find.text('Flat (₹)'));
    await t.tap(find.text('Flat (₹)'));
    await t.pumpAndSettle();
    expect(find.widgetWithText(TextFormField, '25'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, '499'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('packages and their sheet', (t) async {
    await show(t, const WalletPackagesScreen());
    await t.tap(find.text('Add package'));
    await t.pumpAndSettle();
    await t.tap(find.text('Add package').last);
    await t.pumpAndSettle();
    expect(find.text('Enter a package name'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('plans and their sheet', (t) async {
    await show(t, const SubscriptionsScreen());
    await t.tap(find.text('Family Yearly'));
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('Custom days'));
    await t.tap(find.text('Custom days'));
    await t.pumpAndSettle();
    expect(find.widgetWithText(TextFormField, '30'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, '20'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('gst example follows the choice', (t) async {
    await show(t, const GstScreen());
    await t.tap(find.text('GST included'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Customer pays'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('₹847.46'), findsOneWidget);
    expect(find.text('Save changes'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('faq opens, and its editor', (t) async {
    await show(t, const ContentScreen());
    await t.tap(find.text('Do you wash curtains and blankets?'));
    await t.pumpAndSettle();
    await t.tap(find.text('Edit'));
    await t.pumpAndSettle();
    expect(find.text('Edit FAQ'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('a credit without an answer is not sent twice', (t) async {
    final api = _FakeApi();
    await show(t, const WalletCreditsScreen(), api);
    await t.tap(find.text('Choose a customer'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).last, 'priya');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    await t.tap(find.text('Priya Patel'));
    await t.pumpAndSettle();
    expect(find.text('Wallet balance: ₹250'), findsOneWidget);
    await t.enterText(find.byType(TextFormField).at(0), '100');
    await t.enterText(find.byType(TextFormField).at(1), 'Gift');
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('Give ₹100'));
    await t.pumpAndSettle();
    await t.tap(find.text('Give ₹100'));
    await t.pumpAndSettle();
    expect(find.text('₹350'), findsOneWidget);
    final yes = find.text('Yes, give ₹100');
    await t.tap(yes);
    await t.tap(yes); // before the next frame
    await t.pumpAndSettle();
    expect(api.sent, 1);
    await t.tap(yes);
    await t.pumpAndSettle();
    expect(api.sent, 1);
    expect(t.takeException(), isNull);
    await t.tap(find.byTooltip('Close'));
    await t.pumpAndSettle();
    expect(find.text('I checked the history'), findsOneWidget);
  });

  testWidgets('wallet credits in each mode', (t) async {
    await show(t, const WalletCreditsScreen());
    await t.tap(find.text('Many'));
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('By joining date'));
    await t.tap(find.text('By joining date'));
    await t.pumpAndSettle();
    expect(find.text('Joined from'), findsOneWidget);
    await t.scrollUntilVisible(find.text('Load more (4)'), 300, scrollable: find.byType(Scrollable).first);
    expect(t.takeException(), isNull);
  });
}
