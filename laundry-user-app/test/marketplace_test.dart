import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:istreecare_user/core/theme/app_theme.dart';
import 'package:istreecare_user/features/marketplace/data/store_models.dart';
import 'package:istreecare_user/features/marketplace/data/store_repository.dart';
import 'package:istreecare_user/features/marketplace/presentation/discover_screen.dart';
import 'package:istreecare_user/features/marketplace/presentation/storefront_screen.dart';

// A discovery card as the backend sends it.
final _cardJson = {
  'id': 's1',
  'name': 'Sparkle Laundry',
  'code': 'SPK',
  'vendor': {'id': 'v1', 'name': 'Sparkle Co'},
  'city': 'Bangalore',
  'addressLine': '12 MG Road',
  'rating': {'average': 4.5, 'count': 23},
  'distanceKm': 1.2,
  'isOpen': true,
  'isSponsored': true,
  'isFavorite': false,
};

final _storefrontJson = {
  'id': 's1',
  'name': 'Sparkle Laundry',
  'code': 'SPK',
  'vendor': {'id': 'v1', 'name': 'Sparkle Co'},
  'description': 'Premium dry cleaning in the heart of the city.',
  'address': {'line': '12 MG Road', 'city': 'Bangalore', 'state': 'KA', 'pincode': '560001'},
  'phone': '080-1234567',
  'hours': {
    'mon': {'open': '09:00', 'close': '20:00'},
    'sun': {'open': '', 'close': ''},
  },
  'isOpen': true,
  'rating': {'average': 4.5, 'count': 23},
  'isSponsored': false,
  'isFavorite': true,
  'minimumOrder': '149.00',
  'categories': [
    {'id': 'c1', 'name': 'Garments'},
    {'id': 'c2', 'name': 'Bedsheets'},
  ],
  'services': [
    {'id': 'sv1', 'name': 'Dry Clean'},
  ],
  'offers': [
    {'code': 'SPK20', 'title': 'Store launch', 'discountType': 'percentage', 'discountValue': '20', 'scope': 'store'},
  ],
};

void main() {
  group('models', () {
    test('StoreCard parses the discovery card and formats distance', () {
      final card = StoreCard.fromJson(_cardJson);
      expect(card.name, 'Sparkle Laundry');
      expect(card.vendorName, 'Sparkle Co');
      expect(card.ratingAverage, 4.5);
      expect(card.ratingCount, 23);
      expect(card.distanceLabel, '1.2 km away');
      expect(card.isSponsored, isTrue);

      final near = StoreCard.fromJson({..._cardJson, 'distanceKm': 0.45});
      expect(near.distanceLabel, '450 m away');
      final noDist = StoreCard.fromJson({..._cardJson, 'distanceKm': null});
      expect(noDist.distanceLabel, isNull);
    });

    test('Storefront parses hours, offers and builds a service area', () {
      final store = Storefront.fromJson(_storefrontJson);
      expect(store.ratingAverage, 4.5);
      expect(store.isFavorite, isTrue);
      expect(store.minimumOrder, 149.0);
      expect(store.fullAddress, '12 MG Road, Bangalore, KA, 560001');
      expect(store.hours.first.day, 'Monday');
      expect(store.hours.first.label, '09:00 – 20:00');
      expect(store.hours.last.isClosed, isTrue);
      expect(store.offers.single.isStoreOffer, isTrue);
      expect(store.offers.single.headline, '20% OFF');

      final area = store.toServiceArea();
      expect(area, isNotNull);
      expect(area!.storeId, 's1');
      expect(area.pincode, '560001');
      expect(area.minimumOrder, 149.0);
    });

    test('Storefront without a pincode has no service area', () {
      final store = Storefront.fromJson({..._storefrontJson, 'address': {'city': 'Bangalore'}});
      expect(store.toServiceArea(), isNull);
    });

    test('StoreSearchResults groups stores, categories and services', () {
      final res = StoreSearchResults.fromJson({
        'stores': [_cardJson],
        'categories': [{'id': 'c1', 'name': 'Garments'}],
        'services': [{'id': 'sv1', 'name': 'Dry Clean'}],
      });
      expect(res.isEmpty, isFalse);
      expect(res.stores.single.name, 'Sparkle Laundry');
      expect(res.categories.single.name, 'Garments');
      expect(res.services.single.name, 'Dry Clean');
    });
  });

  group('screens', () {
    testWidgets('discover lists nearby stores', (tester) async {
      await tester.pumpWidget(ProviderScope(
        overrides: [
          deviceOriginProvider.overrideWith((ref) async => null),
          nearbyStoresProvider.overrideWith((ref) async => [StoreCard.fromJson(_cardJson)]),
        ],
        child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: const DiscoverStoresScreen()),
      ));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('Stores near you'), findsOneWidget);
      expect(find.text('Sparkle Laundry'), findsOneWidget);
      // No GPS → the distance-sort hint shows.
      expect(find.textContaining('Turn on location'), findsOneWidget);
    });

    testWidgets('storefront shows details, offers and the order action', (tester) async {
      await tester.binding.setSurfaceSize(const Size(500, 2000)); // build the lazy slivers
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(ProviderScope(
        overrides: [storefrontProvider.overrideWith((ref, id) async => Storefront.fromJson(_storefrontJson))],
        child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: const StorefrontScreen(storeId: 's1')),
      ));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('Sparkle Laundry'), findsOneWidget);
      expect(find.text('Order from this store'), findsOneWidget);
      expect(find.textContaining('Minimum order'), findsOneWidget);
      expect(find.text('SPK20'), findsOneWidget);
      expect(find.text('Dry Clean'), findsOneWidget);
    });
  });
}
