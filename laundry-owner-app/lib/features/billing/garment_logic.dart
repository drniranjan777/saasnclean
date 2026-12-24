import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';

const garmentStages = {
  'received': 'Received',
  'washing': 'Washing',
  'dry_cleaning': 'Dry cleaning',
  'ironing': 'Ironing',
  'quality_check': 'Quality check',
  'packed': 'Packed',
  'ready': 'Ready',
  'delivered': 'Delivered',
};

String stageLabel(Object? s) => garmentStages[s] ?? humanize(s);

Tone stageTone(Object? s) => switch (s) {
      'received' => Tone.slate,
      'washing' => Tone.blue,
      'dry_cleaning' => Tone.violet,
      'ironing' => Tone.orange,
      'quality_check' => Tone.amber,
      'packed' => Tone.sky,
      'ready' || 'delivered' => Tone.green,
      _ => Tone.slate,
    };

Tone stateTone(Object? s) => switch (s) {
      'verified' || 'approved' || 'finalized' || 'paid' || 'issued' => Tone.green,
      'discrepancy' || 'pending' || 'partially_paid' => Tone.amber,
      'unpaid' => Tone.red,
      'overpaid' => Tone.blue,
      _ => Tone.slate,
    };

/// One line of a garment's history
String garmentEventText(Map<String, dynamic> e) => switch (e['type']) {
      'status' => '${stageLabel(e['fromValue'])} → ${stageLabel(e['toValue'])}',
      'price_change' || 'discount_change' || 'charges_change' => '${humanize(e['type'])}: ${rupees(e['fromValue'])} → ${rupees(e['toValue'])}',
      'tag_printed' || 'tag_reprinted' => '${humanize(e['type'])} (#${e['toValue']})',
      _ => humanize(e['type']),
    };

String garmentDetails(Map<String, dynamic> g) =>
    [g['color'], g['brand'], g['size'], g['fabric'], g['condition'], g['remarks']].map(str).where((s) => s.isNotEmpty).join(' · ');
