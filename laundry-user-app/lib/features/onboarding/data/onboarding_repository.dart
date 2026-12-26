import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/utils/format.dart';

/// GET /onboarding/app-config: force update, maintenance mode and support contacts.
class AppConfig {
  const AppConfig({
    this.tagline = '',
    this.minimumAppVersion = '1.0.0',
    this.forceUpdate = false,
    this.maintenanceMode = false,
    this.supportPhone,
    this.supportEmail,
    this.termsUrl,
    this.privacyUrl,
    this.currencySymbol = '₹',
    this.onlinePayment = true,
    this.gateway = 'razorpay',
    this.phone = const PhoneRule(),
    this.taxName = 'GST',
    this.regions = const [],
  });

  /// The store's own line under its name (APP_TAGLINE on its server)
  final String tagline;
  final String minimumAppVersion;
  final bool forceUpdate;
  final bool maintenanceMode;
  final String? supportPhone;
  final String? supportEmail;
  final String? termsUrl;
  final String? privacyUrl;
  final String currencySymbol;

  /// Whether customers can pay online now, and with which gateway
  final bool onlinePayment;
  final String gateway;

  /// The country's phone numbers, tax, and emirates instead of pincodes
  final PhoneRule phone;
  final String taxName;
  final List<String> regions;

  factory AppConfig.fromJson(Map<String, dynamic> json) => AppConfig(
        tagline: (json['tagline'] as String? ?? '').trim(),
        minimumAppVersion: json['minimumAppVersion'] as String? ?? '1.0.0',
        forceUpdate: json['forceUpdate'] as bool? ?? false,
        maintenanceMode: json['maintenanceMode'] as bool? ?? false,
        supportPhone: json['supportPhone'] as String?,
        supportEmail: json['supportEmail'] as String?,
        termsUrl: json['termsUrl'] as String?,
        privacyUrl: json['privacyUrl'] as String?,
        // Servers from before other countries send none of these
        currencySymbol: json['currencySymbol'] as String? ?? '₹',
        onlinePayment: json['payment']?['online'] as bool? ?? true,
        gateway: json['payment']?['gateway'] as String? ?? 'razorpay',
        phone: PhoneRule.of(json['phone'], json['country']),
        taxName: json['tax']?['name'] as String? ?? 'GST',
        regions: [for (final r in json['regions'] as List? ?? const []) '$r'],
      );
}

class OnboardingSlide {
  const OnboardingSlide({required this.title, required this.description, this.mediaUrl, this.isVideo = false});

  final String title;
  final String description;
  final String? mediaUrl;
  final bool isVideo;

  factory OnboardingSlide.fromJson(Map<String, dynamic> json) => OnboardingSlide(
        title: json['title'] as String? ?? '',
        description: json['description'] as String? ?? '',
        mediaUrl: json['mediaUrl'] as String?,
        isVideo: json['mediaType'] == 'video',
      );

  /// Shown when the slides can't be loaded, so first launch never gets stuck.
  static const fallback = [
    OnboardingSlide(
      title: 'Well-Trained Professionals',
      description: 'A wide range of experienced service providers for your laundry. We check their backgrounds in detail.',
    ),
    OnboardingSlide(
      title: 'Doorstep Pickup & Delivery',
      description: 'Schedule a pickup when it suits you. We collect and return your clothes right at your door.',
    ),
    OnboardingSlide(
      title: 'Premium Ironing',
      description: 'Crisp, carefully pressed clothes, handled with care and delivered on time.',
    ),
  ];
}

class OnboardingRepository {
  OnboardingRepository(this._dio);

  final Dio _dio;

  Future<AppConfig> appConfig() async {
    try {
      final res = await _dio.get<dynamic>('/onboarding/app-config', options: publicRequest);
      return AppConfig.fromJson(unwrap<Map<String, dynamic>>(res));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<List<OnboardingSlide>> slides() async {
    try {
      final res = await _dio.get<dynamic>('/onboarding/slides', options: publicRequest);
      final list = unwrap<List<dynamic>>(res).cast<Map<String, dynamic>>().map(OnboardingSlide.fromJson).toList();
      return list.isEmpty ? OnboardingSlide.fallback : list;
    } catch (_) {
      return OnboardingSlide.fallback;
    }
  }
}

final onboardingRepositoryProvider = Provider<OnboardingRepository>((ref) => OnboardingRepository(ref.watch(dioProvider)));

final onboardingSlidesProvider = FutureProvider<List<OnboardingSlide>>((ref) => ref.watch(onboardingRepositoryProvider).slides());

/// Loaded on the splash screen; null until then.
class AppConfigController extends Notifier<AppConfig?> {
  @override
  AppConfig? build() => null;

  Future<AppConfig> load() async {
    final config = await ref.read(onboardingRepositoryProvider).appConfig();
    currencySymbol = config.currencySymbol;
    storePhone = config.phone;
    taxName = config.taxName;
    storeRegions = config.regions;
    return state = config;
  }

  /// Asks again when a page with online payment opens: the store may have switched it on or off since the start
  Future<void> refresh() async {
    try {
      await load();
    } catch (_) {/* what the splash screen loaded stays */}
  }
}

final appConfigProvider = NotifierProvider<AppConfigController, AppConfig?>(AppConfigController.new);
