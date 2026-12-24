import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';

RegExp _r(String s) => RegExp(s, caseSensitive: false);

// Names with a garment's word in them that look like something else
final _not = _r(r'petticoat|pant(y|ies)\b|under ?shirt|night|dressing gown|(track|swim|jump|wet|salwar|punjabi|patiala|ladies) ?-?suit|(denim|jeans?) ?jacket|bed ?skirt|pillow|cushion|material|unstitched|fabric');
final _pictures = <(RegExp, String)>[
  (_r(r'blazer|tuxedo|\bcoat\s*(&|\+|and|-)?\s*pants?\b|\bsuits?\b'), 'blazer'),
  (_r(r'\bshorts\b|bermuda|half ?pants?\b'), 'shorts'),
  (_r(r'\bt-?shirt|\btee\b|polo'), 'tshirt'),
  (_r(r'kurta|kurti'), 'kurta'),
  (_r('shirt'), 'shirt'),
  (_r('jean|denim'), 'jeans'),
  (_r(r'pants?\b|trouser|chino'), 'pants'),
  (_r('skirt'), 'skirt'),
  (_r('dress|gown|frock'), 'dress'),
  (_r(r'saree|\bsari\b'), 'saree'),
  (_r('jacket|windcheater|parka'), 'jacket'),
  (_r('knit|sweater|cardigan|pullover|jumper'), 'sweater'),
  (_r('bed|sheet'), 'bedsheet'),
  (_r('curtain|drape'), 'curtain'),
  (_r('towel'), 'towel'),
];

/// Name of the drawing that fits an item, or null
String? garmentPictureFor(String name) => _not.hasMatch(name) ? null : _pictures.where((p) => p.$1.hasMatch(name)).firstOrNull?.$2;

/// A garment's picture: the item's own photo, else a drawing of that garment, else a hanger on a tinted tile.
/// Decorative: the name always stands beside it.
class GarmentPicture extends StatelessWidget {
  const GarmentPicture({super.key, required this.name, this.imageUrl, this.size = 48});
  final String name;
  final Object? imageUrl;
  final double size;

  @override
  Widget build(BuildContext context) {
    final drawing = garmentPictureFor(name);
    final fallback = drawing != null
        ? Image.asset('assets/garments/$drawing.webp', width: size, height: size, fit: BoxFit.contain)
        : IconTile(Icons.checkroom_rounded, size: size);
    final url = mediaUrl(imageUrl);
    return ExcludeSemantics(
      child: url == null
          ? fallback
          : ClipRRect(
              borderRadius: BorderRadius.circular(size * .2),
              child: Image.network(url, width: size, height: size, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback),
            ),
    );
  }
}

/// Icon of a laundry service, from its icon name, code or name
IconData serviceIcon(Map<String, dynamic> s) {
  final t = '${str(s['icon'])} ${str(s['code'])} ${str(s['name'])}'.toLowerCase();
  if (t.contains('dry')) return Icons.dry_cleaning_rounded;
  if (t.contains('fold')) return Icons.layers_rounded;
  if (t.contains('wash') || t.contains('laundry')) return Icons.local_laundry_service_rounded;
  if (t.contains('iron') || t.contains('press') || t.contains('steam')) return Icons.iron_rounded;
  if (t.contains('stain')) return Icons.auto_fix_high_rounded;
  if (t.contains('shoe')) return Icons.ice_skating_rounded;
  return Icons.water_drop_rounded;
}

Tone serviceTone(Map<String, dynamic> s) {
  final i = serviceIcon(s);
  if (i == Icons.dry_cleaning_rounded) return Tone.violet;
  if (i == Icons.iron_rounded) return Tone.orange;
  if (i == Icons.layers_rounded) return Tone.sky;
  return Tone.blue;
}
