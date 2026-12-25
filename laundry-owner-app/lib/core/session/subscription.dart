import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../utils/format.dart';
import 'session.dart';

const _path = '/admin/store-subscription';
const _countryKey = 'owner_country';
const _lockedKey = 'owner_locked';

/// The business's own subscription with us (trial, Monthly, Yearly), as the server tells it.
class StoreSubscription {
  const StoreSubscription(this.json);
  final Map<String, dynamic> json;

  String get status => str(json['status']); // off | trial | active | ended
  bool get locked => json['locked'] == true;
  bool get warn => json['warn'] == true;
  int get daysLeft => toInt(json['daysLeft']);
  String get endsOn => validDay(json['endsOn']);

  // Only the owner is sent these
  List<Map<String, dynamic>> get plans => asList(json['plans']);
  List<Map<String, dynamic>> get payments => asList(json['payments']);
  /// Open stores the plan allows, and how many are open. Null: no limit, or an older server.
  ({int allowed, int used})? get storeLimit {
    final s = asMap(json['stores']);
    return s['allowed'] == null ? null : (allowed: toInt(s['allowed']), used: toInt(s['used']));
  }

  bool get canPayOnline => json['canPayOnline'] == true;

  /// "Your free trial ends in 3 days."
  String get warning {
    final what = status == 'trial' ? 'Your free trial' : 'Your subscription';
    return switch (daysLeft) { 0 => '$what ends today.', 1 => '$what ends tomorrow.', final n => '$what ends in $n days.' };
  }
}

/// Null until the server has answered (an older server never does: the app then works as it always has).
class SubscriptionController extends Notifier<StoreSubscription?> {
  Timer? _timer;
  DateTime _last = DateTime(2000);

  @override
  StoreSubscription? build() {
    final prefs = ref.read(prefsProvider);
    final user = ref.watch(sessionProvider.select((s) => s.user?.id));
    ref.onDispose(() => _timer?.cancel());
    if (user == null) return null;
    final sub = ref.watch(subscriptionEndedProvider).stream.listen((_) {
      if (DateTime.now().difference(_last).inSeconds > 3) load();
    });
    ref.onDispose(sub.cancel);
    _timer = Timer.periodic(const Duration(minutes: 30), (_) => load());
    // Locked last time: open on the lock, not on pages full of errors
    return prefs.getBool(_lockedKey) == true ? const StoreSubscription({'locked': true, 'status': 'ended'}) : null;
  }

  Future<void> load() async {
    _last = DateTime.now();
    try {
      await accept((await ref.read(apiProvider).get(_path)).map);
    } catch (_) {
      // Offline, or an older server
    }
  }

  /// On start and when the app comes back into view, at most once a minute
  Future<void> check() async {
    if (DateTime.now().difference(_last).inSeconds >= 60) await load();
  }

  Future<void> accept(Map<String, dynamic> json) async {
    if (!json.containsKey('locked') || !ref.mounted || !ref.read(sessionProvider).signedIn) return;
    final prefs = ref.read(prefsProvider);
    final country = asMap(json['country']);
    useCountry(country);
    state = StoreSubscription(json);
    await prefs.setString(_countryKey, jsonEncode(country));
    await prefs.setBool(_lockedKey, json['locked'] == true);
  }

  Future<Map<String, dynamic>> order(String period) async => (await ref.read(apiProvider).post('$_path/order', {'period': period})).map;
  Future<String> verify(Map<String, String> ids) => _send('verify', ids);

  /// "I have paid": the server asks Razorpay
  Future<String> recheck() => _send('check');

  Future<String> _send(String what, [Object? body]) async {
    final res = await ref.read(apiProvider).post('$_path/$what', body);
    await accept(res.map);
    return res.message;
  }
}

final subscriptionProvider = NotifierProvider<SubscriptionController, StoreSubscription?>(SubscriptionController.new);

/// Before the first screen: the currency and clock the server gave last time
void restoreCountry(String? saved) {
  try {
    useCountry(asMap(jsonDecode(saved ?? '{}')));
  } catch (_) {/* India until the server answers */}
}

String? savedCountry(SharedPreferences prefs) => prefs.getString(_countryKey);
