import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import 'store_models.dart';

/// Marketplace discovery: nearby stores, search, storefronts and store favourites.
/// Discovery and search are public; favourites need a signed-in customer.
class StoreRepository {
  StoreRepository(this._dio);

  final Dio _dio;

  Future<T> _get<T>(String path, T Function(dynamic data) parse, {Map<String, dynamic>? query, bool public = false}) async {
    try {
      final res = await _dio.get<dynamic>(path, queryParameters: query, options: public ? publicRequest : null);
      return parse(unwrap<dynamic>(res));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  /// Nearby active stores, ranked. [origin] is optional — without it the backend ranks by
  /// rating and reliability only.
  Future<List<StoreCard>> discover({({double lat, double lng})? origin, int limit = 50}) => _get(
        '/stores/discover',
        (d) => (d as List).cast<Map<String, dynamic>>().map(StoreCard.fromJson).toList(),
        query: {'limit': limit, 'lat': ?origin?.lat, 'lng': ?origin?.lng},
        public: true,
      );

  Future<StoreSearchResults> search(String query, {({double lat, double lng})? origin}) => _get(
        '/stores/search',
        (d) => StoreSearchResults.fromJson(d as Map<String, dynamic>),
        query: {'q': query, 'lat': ?origin?.lat, 'lng': ?origin?.lng},
        public: true,
      );

  Future<Storefront> storefront(String id) =>
      _get('/stores/$id', (d) => Storefront.fromJson(d as Map<String, dynamic>), public: true);

  Future<List<StoreCard>> favorites() => _get(
        '/stores/favorites',
        (d) => (d as List).cast<Map<String, dynamic>>().map(StoreCard.fromJson).toList(),
      );

  Future<void> addFavorite(String storeId) async {
    try {
      await _dio.post<dynamic>('/stores/$storeId/favorite');
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<void> removeFavorite(String storeId) async {
    try {
      await _dio.delete<dynamic>('/stores/$storeId/favorite');
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  /// The device's current coordinates, or null if location is off / denied / unavailable.
  /// Never throws — discovery still works without a location.
  Future<({double lat, double lng})?> currentOrigin() async {
    try {
      if (kIsWeb || !await Geolocator.isLocationServiceEnabled()) return null;
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) return null;
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 15)),
      );
      return (lat: pos.latitude, lng: pos.longitude);
    } catch (_) {
      return null;
    }
  }
}

final storeRepositoryProvider = Provider<StoreRepository>((ref) => StoreRepository(ref.watch(dioProvider)));

/// Device coordinates for ranking, resolved once and reused. Null when unavailable.
final deviceOriginProvider = FutureProvider<({double lat, double lng})?>(
  (ref) => ref.watch(storeRepositoryProvider).currentOrigin(),
);

/// Nearby stores, ranked using the device location when it is available.
final nearbyStoresProvider = FutureProvider.autoDispose<List<StoreCard>>((ref) async {
  final origin = await ref.watch(deviceOriginProvider.future);
  return ref.watch(storeRepositoryProvider).discover(origin: origin);
});

final storeSearchProvider = FutureProvider.autoDispose.family<StoreSearchResults, String>((ref, query) async {
  final q = query.trim();
  if (q.length < 2) return const StoreSearchResults();
  final origin = await ref.watch(deviceOriginProvider.future);
  return ref.watch(storeRepositoryProvider).search(q, origin: origin);
});

final storefrontProvider = FutureProvider.autoDispose.family<Storefront, String>(
  (ref, id) => ref.watch(storeRepositoryProvider).storefront(id),
);

final favoriteStoresProvider = FutureProvider.autoDispose<List<StoreCard>>(
  (ref) => ref.watch(storeRepositoryProvider).favorites(),
);

/// Toggles a store favourite and refreshes the lists that show the flag.
Future<bool> toggleStoreFavorite(WidgetRef ref, String storeId, {required bool isFavorite}) async {
  final repo = ref.read(storeRepositoryProvider);
  if (isFavorite) {
    await repo.removeFavorite(storeId);
  } else {
    await repo.addFavorite(storeId);
  }
  ref.invalidate(favoriteStoresProvider);
  ref.invalidate(nearbyStoresProvider);
  ref.invalidate(storefrontProvider(storeId));
  return !isFavorite;
}
