import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:istreecare_user/core/network/api_exception.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/features/auth/application/session_controller.dart';
import 'package:istreecare_user/features/auth/data/auth_models.dart';
import 'package:istreecare_user/features/cart/application/cart_controller.dart';
import 'package:istreecare_user/features/cart/data/cart_models.dart';
import 'package:istreecare_user/features/catalogue/data/catalogue_models.dart';
import 'package:istreecare_user/features/catalogue/data/catalogue_repository.dart';
import 'package:istreecare_user/features/home/presentation/home_screen.dart';
import 'package:istreecare_user/features/location/data/location_models.dart';
import 'package:istreecare_user/features/location/data/location_repository.dart';
import 'package:istreecare_user/features/orders/data/orders_repository.dart';
import 'package:istreecare_user/features/pickup/data/pickup_repository.dart';
import 'package:istreecare_user/features/subscriptions/data/subscriptions_repository.dart';
import 'package:istreecare_user/features/wallet/data/wallet_repository.dart';

class _Session extends SessionController {
  @override
  SessionState build() => const SessionState.signedIn(AppUser(id: 'u1', phone: '9876543210', role: 'customer', name: 'Asha Rao'));
}

class _Area extends ServiceAreaController {
  @override
  ServiceArea? build() => const ServiceArea(pincode: '500039', area: 'Uppal', city: 'Hyderabad', storeId: 's1', storeName: 'Main Store');
}

class _Cart extends CartController {
  @override
  Future<Cart> build() async => Cart.fromJson({'items': [], 'totalQuantity': 0, 'subtotal': 0, 'deliveryFee': 0, 'total': 0});
}

final _garment = Category.fromJson({
  'id': 'c1',
  'name': 'Garment',
  'subCategories': [
    {'id': 'w', 'name': 'Woman'},
    {'id': 'm', 'name': 'Man'},
    {'id': 'k', 'name': 'Kids'},
    {'id': 's', 'name': 'Saree'},
  ],
});

List<CatalogueItem> _items(String? sub) => [
      CatalogueItem.fromJson({'id': 'i1', 'name': 'Blazers', 'price': '120', 'originalPrice': '150', 'discountPercent': 20, 'isLimitedOffer': true, 'subCategory': {'name': sub}}),
      CatalogueItem.fromJson({'id': 'i2', 'name': 'Pants', 'price': '50', 'description': 'Clean & Fresh'}),
      CatalogueItem.fromJson({'id': 'i3', 'name': 'T-shirt', 'price': '50', 'description': 'Everyday Freshness'}),
      CatalogueItem.fromJson({'id': 'i4', 'name': 'Shirt', 'price': '50', 'description': 'Crisp & Clean'}),
      CatalogueItem.fromJson({'id': 'i5', 'name': 'Kurta', 'price': '60'}),
    ];

Order _order(String number, String status) => Order.fromJson({
      'id': 'o$number',
      'orderNumber': number,
      'status': status,
      'orderType': 'online',
      'paymentMethod': 'cod',
      'total': '170',
      'pickupDate': '2026-12-26',
      'timeSlot': '08:00 AM - 10:00 AM',
      'items': [
        {'itemId': 'i1', 'name': 'Shirt', 'quantity': 2, 'price': '50', 'lineTotal': '100'},
      ],
    });

List _overrides({bool pickupOn = true, List<String?>? asked, List<Order> orders = const [], bool categoriesFail = false}) => [
      recentOrdersProvider.overrideWith((ref) async => orders),
      mySubscriptionProvider.overrideWith((ref) async => null),
      sessionProvider.overrideWith(_Session.new),
      serviceAreaProvider.overrideWith(_Area.new),
      cartProvider.overrideWith(_Cart.new),
      walletBalanceProvider.overrideWith((ref) async => 500),
      categoriesProvider.overrideWith((ref) async => categoriesFail
          ? throw ApiException('Server is busy')
          : [
              _garment,
              Category.fromJson({'id': 'c2', 'name': 'Bedsheets'}),
              Category.fromJson({'id': 'c3', 'name': 'Curtains'}),
            ]),
      categoryItemsProvider.overrideWith((ref, key) async {
        asked?.add(key.$2);
        return _items(key.$2);
      }),
      promosProvider.overrideWith((ref) async => [Promo.fromJson({'code': 'FRESH20', 'title': 'Festive', 'discountType': 'percentage', 'discountValue': '20'})]),
      pickupConfigProvider.overrideWith((ref, id) async => PickupConfig.fromJson({
            'enabled': pickupOn,
            'bulkEnabled': true,
            'charges': {'freeAbove': 250, 'charge': 50, 'deliveryCharge': 50, 'pickupCharge': 0},
          })),
    ];

final _page = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).first;

Future<void> _show(WidgetTester tester, List overrides, {Size size = const Size(360, 740), double textScale = 1}) async {
  tester.view.physicalSize = size * 3;
  tester.view.devicePixelRatio = 3;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  await tester.pumpWidget(ProviderScope(
    overrides: [...overrides],
    child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: const HomeScreen()),
  ));
  await tester.pumpAndSettle();
}

Future<void> _scrollTo(WidgetTester tester, Finder finder) async {
  await tester.scrollUntilVisible(finder, 150, scrollable: _page);
  await Scrollable.ensureVisible(tester.element(finder), alignment: 0.5);
  await tester.pumpAndSettle();
}

void main() {
  for (final (size, scale) in const [(Size(320, 640), 1.0), (Size(360, 740), 1.0), (Size(360, 740), 1.3), (Size(390, 844), 1.0), (Size(430, 932), 1.0)]) {
    testWidgets('home at ${size.width.toInt()}×${size.height.toInt()}, text ×$scale: every section shows and fits', (tester) async {
      await _show(tester, _overrides(orders: [_order('0042', 'in_process'), _order('0041', 'confirmed'), _order('0030', 'delivered')]), size: size, textScale: scale);

      expect(find.text('AR'), findsOneWidget); // avatar initials
      expect(find.textContaining('Asha'), findsOneWidget);
      expect(find.text('Delivering to'), findsOneWidget);
      expect(find.text('Hyderabad 500039'), findsOneWidget);
      expect(find.textContaining('Search'), findsOneWidget);

      await _scrollTo(tester, find.text('Order #0042')); // the newest order in progress
      expect(find.text('Cleaning & ironing'), findsOneWidget);
      expect(find.text('See all my orders'), findsOneWidget);
      await _scrollTo(tester, find.text('Book Pickup'));
      expect(find.text('Free pickup & delivery from ₹250'), findsOneWidget);
      await _scrollTo(tester, find.text('What needs cleaning?'));
      expect(find.text('Bedsheets'), findsWidgets);
      await _scrollTo(tester, find.text('FRESH20'));
      await _scrollTo(tester, find.text('₹500'));
      expect(find.text('See plans'), findsOneWidget);
      await _scrollTo(tester, find.text('Woman'));
      await _scrollTo(tester, find.text('Blazers'));
      expect(find.text('Limited Time Offer'), findsOneWidget);
      expect(find.text('-20%'), findsOneWidget);
      expect(find.text('₹150'), findsOneWidget); // old price
      await _scrollTo(tester, find.text('See More'));
      expect(find.text('Kurta'), findsNothing); // four services, then See More
      await _scrollTo(tester, find.text('Order again'));
      await _scrollTo(tester, find.text('How it works'));
      await tester.drag(_page, const Offset(0, -2000));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('choosing another sub-category reloads its services; pickup card replaced when switched off', (tester) async {
    final asked = <String?>[];
    await _show(tester, _overrides(pickupOn: false, asked: asked));
    expect(find.text('Schedule a pickup'), findsNothing);
    expect(find.text('Fresh clothes, better care'), findsOneWidget);
    await _scrollTo(tester, find.text('Man'));
    expect(asked, [null]); // all of the category, also items without a sub-category
    await tester.tap(find.text('Man'));
    await tester.pumpAndSettle();
    expect(asked.last, 'm');
    await _scrollTo(tester, find.text('See More'));
    expect(find.text('Book Pickup'), findsNothing);
  });

  testWidgets('no orders: no order cards; a failed price list shows the message and Try again', (tester) async {
    await _show(tester, _overrides(categoriesFail: true));
    expect(find.text('Track'), findsNothing);
    await _scrollTo(tester, find.text('Try again'));
    expect(find.text('Server is busy'), findsOneWidget);
    await _scrollTo(tester, find.text('How it works')); // the rest of the page still works
    expect(find.text('Order again'), findsNothing);
  });
}
