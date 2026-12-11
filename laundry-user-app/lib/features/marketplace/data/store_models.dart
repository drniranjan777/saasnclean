import '../../../core/utils/format.dart';
import '../../location/data/location_models.dart';

/// A compact storefront card from `/stores/discover`, `/stores/search` and `/stores/favorites`.
class StoreCard {
  const StoreCard({
    required this.id,
    required this.name,
    this.code,
    this.vendorName,
    this.logoUrl,
    this.bannerUrl,
    this.city,
    this.addressLine,
    this.ratingAverage = 0,
    this.ratingCount = 0,
    this.distanceKm,
    this.isOpen,
    this.isSponsored = false,
    this.isFavorite = false,
  });

  final String id;
  final String name;
  final String? code;
  final String? vendorName;
  final String? logoUrl;
  final String? bannerUrl;
  final String? city;
  final String? addressLine;
  final double ratingAverage;
  final int ratingCount;
  final double? distanceKm;
  final bool? isOpen;
  final bool isSponsored;
  final bool isFavorite;

  /// "1.2 km away" / "450 m away" / null when distance is unknown.
  String? get distanceLabel {
    final d = distanceKm;
    if (d == null) return null;
    return d < 1 ? '${(d * 1000).round()} m away' : '${d.toStringAsFixed(1)} km away';
  }

  StoreCard copyWith({bool? isFavorite}) => StoreCard(
        id: id,
        name: name,
        code: code,
        vendorName: vendorName,
        logoUrl: logoUrl,
        bannerUrl: bannerUrl,
        city: city,
        addressLine: addressLine,
        ratingAverage: ratingAverage,
        ratingCount: ratingCount,
        distanceKm: distanceKm,
        isOpen: isOpen,
        isSponsored: isSponsored,
        isFavorite: isFavorite ?? this.isFavorite,
      );

  factory StoreCard.fromJson(Map<String, dynamic> json) {
    final rating = json['rating'];
    return StoreCard(
      id: json['id'] as String,
      name: json['name'] as String? ?? '',
      code: json['code'] as String?,
      vendorName: (json['vendor'] as Map<String, dynamic>?)?['name'] as String?,
      logoUrl: json['logoUrl'] as String?,
      bannerUrl: json['bannerUrl'] as String?,
      city: json['city'] as String?,
      addressLine: json['addressLine'] as String?,
      ratingAverage: rating is Map ? toDouble(rating['average']) : toDouble(rating),
      ratingCount: rating is Map ? (rating['count'] as num?)?.toInt() ?? 0 : 0,
      distanceKm: json['distanceKm'] == null ? null : toDouble(json['distanceKm']),
      isOpen: json['isOpen'] as bool?,
      isSponsored: json['isSponsored'] == true,
      isFavorite: json['isFavorite'] == true,
    );
  }
}

/// A catalogue category as shown on a storefront / in search (lightweight).
class StoreCategory {
  const StoreCategory({required this.id, required this.name, this.imageUrl});

  final String id;
  final String name;
  final String? imageUrl;

  factory StoreCategory.fromJson(Map<String, dynamic> json) =>
      StoreCategory(id: json['id'] as String, name: json['name'] as String? ?? '', imageUrl: json['imageUrl'] as String?);
}

/// A named service offered by the store (lightweight).
class StoreService {
  const StoreService({required this.id, required this.name});

  final String id;
  final String name;

  factory StoreService.fromJson(Map<String, dynamic> json) =>
      StoreService(id: json['id'] as String, name: json['name'] as String? ?? '');
}

/// An offer eligible on a storefront. [scope] is 'store' (vendor-funded) or 'global'.
class StoreOffer {
  const StoreOffer({required this.code, required this.title, this.discountType, this.discountValue = 0, this.minOrderAmount, this.scope = 'global'});

  final String code;
  final String title;
  final String? discountType;
  final double discountValue;
  final double? minOrderAmount;
  final String scope;

  bool get isStoreOffer => scope == 'store';
  String get headline => discountType == 'percentage' ? '${discountValue.toStringAsFixed(0)}% OFF' : '${rupees(discountValue)} OFF';

  factory StoreOffer.fromJson(Map<String, dynamic> json) => StoreOffer(
        code: json['code'] as String? ?? '',
        title: json['title'] as String? ?? json['code'] as String? ?? '',
        discountType: json['discountType'] as String?,
        discountValue: toDouble(json['discountValue']),
        minOrderAmount: json['minOrderAmount'] == null ? null : toDouble(json['minOrderAmount']),
        scope: json['scope'] as String? ?? 'global',
      );
}

/// One day's opening hours.
class StoreHours {
  const StoreHours({required this.day, this.open, this.close});

  final String day;
  final String? open;
  final String? close;

  bool get isClosed => open == null || close == null || open!.isEmpty || close!.isEmpty;
  String get label => isClosed ? 'Closed' : '$open – $close';
}

const _weekOrder = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const _weekNames = {'mon': 'Monday', 'tue': 'Tuesday', 'wed': 'Wednesday', 'thu': 'Thursday', 'fri': 'Friday', 'sat': 'Saturday', 'sun': 'Sunday'};

List<StoreHours> _parseHours(Object? raw) {
  if (raw is! Map) return const [];
  final map = raw.map((k, v) => MapEntry('$k'.toLowerCase(), v));
  return _weekOrder.where(map.containsKey).map((d) {
    final day = map[d];
    return StoreHours(day: _weekNames[d] ?? d, open: day is Map ? day['open'] as String? : null, close: day is Map ? day['close'] as String? : null);
  }).toList();
}

/// Full storefront from `GET /stores/:id`.
class Storefront {
  const Storefront({
    required this.id,
    required this.name,
    this.code,
    this.vendorId,
    this.vendorName,
    this.logoUrl,
    this.bannerUrl,
    this.description,
    this.city,
    this.state,
    this.pincode,
    this.addressLine,
    this.phone,
    this.hours = const [],
    this.isOpen,
    this.ratingAverage = 0,
    this.ratingCount = 0,
    this.isSponsored = false,
    this.isFavorite = false,
    this.minimumOrder,
    this.categories = const [],
    this.services = const [],
    this.offers = const [],
  });

  final String id;
  final String name;
  final String? code;
  final String? vendorId;
  final String? vendorName;
  final String? logoUrl;
  final String? bannerUrl;
  final String? description;
  final String? city;
  final String? state;
  final String? pincode;
  final String? addressLine;
  final String? phone;
  final List<StoreHours> hours;
  final bool? isOpen;
  final double ratingAverage;
  final int ratingCount;
  final bool isSponsored;
  final bool isFavorite;
  final double? minimumOrder;
  final List<StoreCategory> categories;
  final List<StoreService> services;
  final List<StoreOffer> offers;

  String get fullAddress => [addressLine, city, state, pincode].where((s) => s != null && s.isNotEmpty).join(', ');

  /// The service area to remember when the customer picks this store to order from.
  ServiceArea? toServiceArea() {
    if (pincode == null || pincode!.isEmpty) return null;
    return ServiceArea(
      pincode: pincode!,
      area: addressLine,
      city: city,
      state: state,
      storeId: id,
      storeName: name,
      minimumOrder: minimumOrder,
    );
  }

  factory Storefront.fromJson(Map<String, dynamic> json) {
    final address = (json['address'] as Map<String, dynamic>?) ?? const {};
    final rating = (json['rating'] as Map<String, dynamic>?) ?? const {};
    List<T> list<T>(String key, T Function(Map<String, dynamic>) parse) =>
        ((json[key] as List?) ?? const []).cast<Map<String, dynamic>>().map(parse).toList();
    return Storefront(
      id: json['id'] as String,
      name: json['name'] as String? ?? '',
      code: json['code'] as String?,
      vendorId: (json['vendor'] as Map<String, dynamic>?)?['id'] as String?,
      vendorName: (json['vendor'] as Map<String, dynamic>?)?['name'] as String?,
      logoUrl: json['logoUrl'] as String?,
      bannerUrl: json['bannerUrl'] as String?,
      description: json['description'] as String?,
      addressLine: address['line'] as String?,
      city: address['city'] as String?,
      state: address['state'] as String?,
      pincode: address['pincode'] as String?,
      phone: json['phone'] as String?,
      hours: _parseHours(json['hours']),
      isOpen: json['isOpen'] as bool?,
      ratingAverage: toDouble(rating['average']),
      ratingCount: (rating['count'] as num?)?.toInt() ?? 0,
      isSponsored: json['isSponsored'] == true,
      isFavorite: json['isFavorite'] == true,
      minimumOrder: json['minimumOrder'] == null ? null : toDouble(json['minimumOrder']),
      categories: list('categories', StoreCategory.fromJson),
      services: list('services', StoreService.fromJson),
      offers: list('offers', StoreOffer.fromJson),
    );
  }
}

/// Grouped results from `GET /stores/search`.
class StoreSearchResults {
  const StoreSearchResults({this.stores = const [], this.categories = const [], this.services = const []});

  final List<StoreCard> stores;
  final List<StoreCategory> categories;
  final List<StoreService> services;

  bool get isEmpty => stores.isEmpty && categories.isEmpty && services.isEmpty;

  factory StoreSearchResults.fromJson(Map<String, dynamic> json) => StoreSearchResults(
        stores: ((json['stores'] as List?) ?? const []).cast<Map<String, dynamic>>().map(StoreCard.fromJson).toList(),
        categories: ((json['categories'] as List?) ?? const []).cast<Map<String, dynamic>>().map(StoreCategory.fromJson).toList(),
        services: ((json['services'] as List?) ?? const []).cast<Map<String, dynamic>>().map(StoreService.fromJson).toList(),
      );
}
