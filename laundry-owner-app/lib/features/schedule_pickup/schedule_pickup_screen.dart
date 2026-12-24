import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import 'activity_tab.dart';
import 'bookings_tab.dart';
import 'charges_tab.dart';
import 'dates_tab.dart';
import 'pickup_data.dart';
import 'settings_tab.dart';
import 'slots_tab.dart';
import 'stores_tab.dart';

/// Bulk pickups booked in the customer app, and the rules that decide which dates and slots customers can choose.
/// Branch staff see their store's bookings and read the rules; the owner changes them.
class SchedulePickupScreen extends ConsumerWidget {
  const SchedulePickupScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tabs = <(String, Widget)>[
      ('Bookings', const BookingsTab()),
      ('Time slots', const SlotsTab()),
      ('Dates', const DatesTab()),
      ('Charges', const ChargesTab()),
      ('Stores', const StoresTab()),
      ('Settings', const SettingsTab()),
      if (ref.watch(pickupOwnerProvider)) ('Activity', const ActivityTab()),
    ];
    return DefaultTabController(
      key: ValueKey(tabs.length),
      length: tabs.length,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Schedule pickup'),
          actions: [
            IconButton(tooltip: 'Pickup partners', onPressed: () => context.push(Routes.partners), icon: const Icon(Icons.two_wheeler_rounded)),
            const SizedBox(width: 4),
          ],
          bottom: TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [for (final t in tabs) Tab(text: t.$1)]),
        ),
        body: TabBarView(children: [for (final t in tabs) t.$2]),
      ),
    );
  }
}
