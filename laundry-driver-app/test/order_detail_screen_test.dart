import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:istreecare_driver/core/theme/app_theme.dart';
import 'package:istreecare_driver/features/orders/data/driver_order.dart';
import 'package:istreecare_driver/features/orders/data/orders_repository.dart';
import 'package:istreecare_driver/features/orders/data/partner_billing.dart';
import 'package:istreecare_driver/features/orders/presentation/order_detail_screen.dart';

/// A cash-on-delivery app order for 2 shirts and 1 trousers (₹118). At pickup the partner found 2 shirts,
/// a door curtain and a knitwear, but no trousers.
DriverOrder pickedUpOrder({String status = 'picked_up', String stage = 'to_store', String? pricingStatus}) => DriverOrder.fromJson({
      'id': 'b1',
      'orderNumber': '0016',
      'status': status,
      'stage': stage,
      'customer': {'name': 'Asha Rao', 'phone': '9876500000'},
      'store': {'name': 'Main Store', 'phone': '9800000000', 'addressLine': '1 Store St'},
      'items': [
        {'name': 'Shirt', 'itemId': 'shirt', 'quantity': 2, 'pickupQuantity': 2},
        {'name': 'Trousers', 'itemId': 'trousers', 'quantity': 1, 'pickupQuantity': 0},
        {'name': 'Door Curtain', 'itemId': 'curtain', 'quantity': 0, 'pickupQuantity': 1},
        {'name': 'Knitwear', 'itemId': 'knit', 'quantity': 0, 'pickupQuantity': 1},
      ],
      'itemCount': 3,
      'pickupCount': 4,
      'paymentMethod': 'cod',
      'total': '118.00',
      'amountToCollect': 118,
      'pricingStatus': pricingStatus,
    });

Future<void> pumpDetail(WidgetTester tester, DriverOrder order) async {
  await tester.binding.setSurfaceSize(const Size(420, 1400));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(ProviderScope(
    overrides: [
      orderByIdProvider('b1').overrideWith((ref) async => order),
      orderSummaryProvider('b1').overrideWith((ref) async => const OrderSummary(invoiceNumber: 'INV-00019', total: 190, balanceDue: 190, totalGarments: 4)),
      partnerCatalogueProvider.overrideWith((ref) async => const PartnerCatalogue(
            services: [PartnerService(id: 'laundry', name: 'Laundry', isDefault: true)],
            items: [CatalogueItem(id: 'shirt', name: 'Shirt')],
          )),
    ],
    child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: const OrderDetailScreen(orderId: 'b1')),
  ));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('after pickup: collected counts, no price until the store prices it, and the pickup can be edited', (tester) async {
    await pumpDetail(tester, pickedUpOrder());

    expect(find.text('Collected (4)'), findsOneWidget);
    expect(find.text('Added at pickup'), findsNWidgets(2));
    expect(find.text('Not collected · ordered 1'), findsOneWidget);
    expect(find.text('Cash on delivery · price set by the store after counting'), findsOneWidget);
    expect(find.textContaining('₹'), findsNothing); // neither the estimate nor an amount to collect
    expect(find.text('Bill & payment'), findsNothing);

    expect(find.text('Handed to store'), findsOneWidget);
    await tester.tap(find.text('Edit items'));
    await tester.pumpAndSettle();
    expect(find.text('Edit pickup'), findsOneWidget);
    expect(find.text('Save changes'), findsOneWidget);
    // Starts from what was recorded: 2 + 0 + 1 + 1
    expect(find.textContaining('Total 4 · the order says 3'), findsOneWidget);
  });

  testWidgets('out for delivery: the store\'s price, the bill and the cash to collect', (tester) async {
    await pumpDetail(tester, pickedUpOrder(status: 'out_for_delivery', stage: 'delivery', pricingStatus: 'finalized'));

    expect(find.text('Cash on delivery · ₹118'), findsOneWidget);
    expect(find.text('Collect'), findsOneWidget);
    expect(find.text('Bill & payment'), findsOneWidget);
    expect(find.text('Edit items'), findsNothing);
  });

  test('cash is collected only at delivery, and edits stop at the handover', () {
    expect(pickedUpOrder().cashToCollect, 0);
    expect(pickedUpOrder().canEditPickup, isTrue);
    expect(pickedUpOrder(status: 'in_process', stage: 'at_store').canEditPickup, isFalse);
    expect(pickedUpOrder(status: 'out_for_delivery', stage: 'delivery').cashToCollect, 118);
  });
}
