import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';

/// The order of the statuses in filters
const orderStatuses = [
  'pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process', 'ready', //
  'out_for_delivery', 'delivered', 'ready_for_pickup', 'collected', 'cancelled',
];

Tone statusTone(String status) => switch (status) {
      'pending' => Tone.amber,
      'confirmed' || 'pickup_scheduled' || 'picked_up' => Tone.blue,
      'in_process' => Tone.sky,
      'ready' || 'delivered' || 'collected' => Tone.green,
      'ready_for_pickup' => Tone.violet,
      'out_for_delivery' => Tone.orange,
      'cancelled' => Tone.red,
      _ => Tone.slate,
    };

class StatusPill extends StatelessWidget {
  const StatusPill(this.status, {super.key});
  final Object? status;

  @override
  Widget build(BuildContext context) => Pill(humanize(status), tone: statusTone(str(status)), dot: true);
}

/// Icon and one line of text (a phone, a store, a time).
class IconLine extends StatelessWidget {
  const IconLine(this.icon, this.text, {super.key, this.color = AppColors.muted, this.lines = 1});
  final IconData icon;
  final String text;
  final Color color;
  final int lines;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 3),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 1), child: Icon(icon, size: 15, color: color)),
          const SizedBox(width: 6),
          Expanded(child: Text(text, maxLines: lines, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: color))),
        ]),
      );
}
