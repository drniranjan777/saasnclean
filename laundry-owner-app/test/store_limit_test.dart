import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/session/store_scope.dart';
import 'package:laundry_owner/core/session/subscription.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/locations/locations_screen.dart';

class _Plan extends SubscriptionController {
  _Plan(this.stores);
  final Object? stores;
  @override
  StoreSubscription? build() => StoreSubscription({'status': 'active', 'stores': ?stores});
}

Future<void> _show(WidgetTester t, Object? stores) async {
  await t.pumpWidget(const SizedBox());
  await t.pumpWidget(ProviderScope(
    overrides: [
      subscriptionProvider.overrideWith(() => _Plan(stores)),
      storesProvider.overrideWith((ref) async => [{'id': 's1', 'name': 'Main Store', 'code': 'MAIN', 'isActive': true}]),
    ],
    child: MaterialApp(theme: AppTheme.light(useGoogleFonts: false), home: const LocationsScreen()),
  ));
  await t.pump(const Duration(milliseconds: 300));
}

void main() {
  testWidgets('stores allowed: told on the Stores page, and Add store is gone when the plan is full', (t) async {
    await _show(t, {'allowed': 2, 'used': 1});
    expect(find.text('1 of 2 stores in your plan is open.'), findsOneWidget);
    expect(find.text('Add store'), findsOneWidget);
    await _show(t, {'allowed': 2, 'used': 2});
    expect(find.text('2 of 2 stores in your plan are open. Contact NClean to add more.'), findsOneWidget);
    expect(find.text('Add store'), findsNothing);
  });

  testWidgets('no limit, or a server that says nothing about it: as before', (t) async {
    for (final stores in [{'allowed': null, 'used': 4}, null]) {
      await _show(t, stores);
      expect(find.textContaining('in your plan'), findsNothing);
      expect(find.text('Add store'), findsOneWidget);
    }
  });
}
