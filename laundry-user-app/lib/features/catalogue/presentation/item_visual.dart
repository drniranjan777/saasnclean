import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/utils/format.dart';

/// Icons for the keys of the admin panel's cloth icon library (items.icon / categories.icon).
/// The admin uses Game Icons; the closest Font Awesome / Material icon is used here.
final Map<String, IconData> _iconsByKey = {
  for (final k in ['shirt', 'tshirt', 'polo', 'kurta', 'top', 'tank-top', 'hoodie', 'sweater']) k: FontAwesomeIcons.shirt.data,
  for (final k in ['trousers', 'jeans', 'shorts', 'underwear', 'boxers', 'belt', 'robe', 'dupatta', 'hanger']) k: Icons.checkroom,
  for (final k in ['skirt', 'dress', 'gown', 'frock', 'lehenga', 'saree']) k: FontAwesomeIcons.personDress.data,
  for (final k in ['jacket', 'coat', 'overcoat', 'waistcoat', 'leather-vest']) k: FontAwesomeIcons.vest.data,
  for (final k in ['suit', 'tie', 'bow-tie']) k: FontAwesomeIcons.userTie.data,
  'baby': FontAwesomeIcons.baby.data,
  'kids-dress': FontAwesomeIcons.childDress.data,
  'socks': FontAwesomeIcons.socks.data,
  for (final k in ['cap', 'hat', 'winter-hat']) k: FontAwesomeIcons.hatCowboy.data,
  for (final k in ['gloves', 'winter-gloves']) k: FontAwesomeIcons.mitten.data,
  'soft-toy': Icons.toys_outlined,
  for (final k in ['shoes', 'sneakers', 'boots', 'heels', 'sandals']) k: FontAwesomeIcons.shoePrints.data,
  for (final k in ['handbag', 'bag', 'school-bag']) k: FontAwesomeIcons.bagShopping.data,
  'backpack': Icons.backpack_outlined,
  for (final k in ['bed', 'double-bed', 'blanket']) k: Icons.king_bed_outlined,
  'single-bed': Icons.single_bed_outlined,
  for (final k in ['pillow', 'mattress']) k: FontAwesomeIcons.mattressPillow.data,
  for (final k in ['curtain', 'door-curtain']) k: Icons.curtains_outlined,
  'window': Icons.window_outlined,
  'towel': Icons.dry_cleaning_outlined,
  'sofa': FontAwesomeIcons.couch.data,
  'carpet': FontAwesomeIcons.rug.data,
  'table-cloth': Icons.table_restaurant_outlined,
  'clothes': FontAwesomeIcons.shirtsinbulk.data,
  'wash': Icons.local_laundry_service_outlined,
  'iron': Icons.iron_outlined,
  'dry-clean': Icons.dry_cleaning_outlined,
};

/// Same rules as the admin panel's clothIcons.js, so an item without its own icon gets the same kind of icon.
const _nameRules = <(String, String)>[
  (r'\bt-?shirt|\btee\b', 'tshirt'), ('polo', 'polo'), ('kurta|kurti', 'kurta'), ('hoodie|sweatshirt', 'hoodie'),
  (r'blouse|\btops?\b|camisole', 'top'), (r'tank|singlet|\bvest\b|baniyan|banian', 'tank-top'), ('shirt', 'shirt'),
  ('jean|denim', 'jeans'), ('pant|trouser|pyjama|pajama|legging|chino|salwar|dhoti', 'trousers'), ('boxer', 'boxers'),
  (r'underwear|innerwear|brief|panty|panties|lingerie|\bbra\b', 'underwear'), ('short', 'shorts'), ('skirt', 'skirt'),
  ('gown', 'gown'), ('frock', 'frock'), ('lehenga|ghagra|choli', 'lehenga'), ('dress', 'dress'),
  (r'saree|\bsari\b|kimono', 'saree'), ('dupatta|stole|shawl|scarf|muffler|fabric', 'dupatta'),
  ('robe|nighty|nightwear|nightgown', 'robe'), ('sherwani|achkan|overcoat|trench', 'overcoat'), ('waistcoat|nehru', 'waistcoat'),
  (r'\bsuits?\b|tuxedo', 'suit'), ('blazer|jacket|windcheater|parka', 'jacket'), (r'\bcoat', 'coat'),
  ('knit|sweater|wool|cardigan|pullover|jumper', 'sweater'), ('bow ?tie', 'bow-tie'), (r'\btie\b', 'tie'), ('belt', 'belt'),
  ('beanie|woollen cap|monkey cap', 'winter-hat'), (r'\bcap\b', 'cap'), (r'\bhat\b', 'hat'), ('mitten|winter glove', 'winter-gloves'),
  ('glove', 'gloves'), ('sock|stocking', 'socks'), ('sneaker|canvas', 'sneakers'), ('boot', 'boots'), ('heel', 'heels'),
  ('sandal|slipper|chappal|flip', 'sandals'), ('shoe', 'shoes'), ('handbag|purse|clutch', 'handbag'), ('backpack|rucksack', 'backpack'),
  ('school ?bag', 'school-bag'), ('bag', 'bag'), ('teddy|soft toy|plush|toy', 'soft-toy'), ('mattress', 'mattress'),
  ('pillow|cushion', 'pillow'), ('blanket|quilt|duvet|comforter|razai|rajai|dohar', 'blanket'),
  ('(double|king|queen).*(bed|sheet)|(bed|sheet).*(double|king|queen)', 'double-bed'), ('single.*(bed|sheet)|(bed|sheet).*single', 'single-bed'),
  ('bed|sheet|linen', 'bed'), ('door curtain|drape', 'door-curtain'), ('blind', 'window'), ('curtain', 'curtain'),
  ('towel|napkin', 'towel'), ('sofa|couch', 'sofa'), (r'carpet|\brug\b|\bmat\b|doormat', 'carpet'),
  ('table ?cloth|table cover|table runner', 'table-cloth'), ('baby|infant|romper|onesie|newborn', 'baby'), (r'\bkids?\b|child', 'kids-dress'),
  ('dry ?clean', 'dry-clean'), ('iron|press', 'iron'), ('wash|laundry|fold', 'wash'),
];

String? iconKeyForName(String name) {
  for (final (pattern, key) in _nameRules) {
    if (RegExp(pattern, caseSensitive: false).hasMatch(name)) return key;
  }
  return null;
}

/// The item's own icon, else one from its name, else its category's, else a hanger.
IconData iconFor({String? icon, String? name, String? categoryIcon}) =>
    _iconsByKey[icon] ?? _iconsByKey[iconKeyForName(name ?? '')] ?? _iconsByKey[categoryIcon] ?? Icons.checkroom;

// Names with a garment's word in them that look like something else (same rules as the owner app's garment_picture.dart)
final _notGarment = RegExp(r'petticoat|pant(y|ies)\b|under ?shirt|night|dressing gown|(track|swim|jump|wet|salwar|punjabi|patiala|ladies) ?-?suit|(denim|jeans?) ?jacket|bed ?skirt|pillow|cushion|material|unstitched|fabric', caseSensitive: false);
final _garments = [
  for (final (pattern, picture) in const [
    (r'blazer|tuxedo|\bcoat\s*(&|\+|and|-)?\s*pants?\b|\bsuits?\b', 'blazer'),
    (r'\bshorts\b|bermuda|half ?pants?\b', 'shorts'),
    (r'\bt-?shirt|\btee\b|polo', 'tshirt'),
    ('kurta|kurti', 'kurta'),
    ('shirt', 'shirt'),
    ('jean|denim', 'jeans'),
    (r'pants?\b|trouser|chino', 'pants'),
    ('skirt', 'skirt'),
    ('dress|gown|frock', 'dress'),
    (r'saree|\bsari\b', 'saree'),
    ('jacket|windcheater|parka', 'jacket'),
    ('knit|sweater|cardigan|pullover|jumper', 'sweater'),
    ('bed|sheet', 'bedsheet'),
    ('curtain|drape', 'curtain'),
    ('towel', 'towel'),
  ])
    (RegExp(pattern, caseSensitive: false), picture),
];

// For a name that says nothing ("Garment"), the icon chosen in the panel
const _garmentByIcon = {
  'shirt': 'shirt', 'tshirt': 'tshirt', 'polo': 'tshirt', 'kurta': 'kurta', 'trousers': 'pants', 'jeans': 'jeans', 'shorts': 'shorts', 'skirt': 'skirt', 'dress': 'dress',
  'gown': 'dress', 'frock': 'dress', 'saree': 'saree', 'jacket': 'jacket', 'suit': 'blazer', 'coat': 'blazer', 'sweater': 'sweater', 'bed': 'bedsheet', 'double-bed': 'bedsheet',
  'single-bed': 'bedsheet', 'curtain': 'curtain', 'door-curtain': 'curtain', 'towel': 'towel',
};

/// The picture in assets/garments that fits, or null
String? garmentPicture({String? name, String? icon}) {
  final n = name ?? '';
  if (_notGarment.hasMatch(n)) return null;
  final found = _garments.where((g) => g.$1.hasMatch(n)).firstOrNull?.$2 ?? (iconKeyForName(n) == null ? _garmentByIcon[icon] : null);
  return found == null ? null : 'assets/garments/$found.webp';
}

/// Item picture: its own photo if it has one, else a picture of that garment, else its icon; the last two on a soft tile.
class ItemVisual extends StatelessWidget {
  const ItemVisual({super.key, this.imageUrl, this.icon, this.name, this.categoryIcon, this.size = 64});

  final String? imageUrl;
  final String? icon;
  final String? name;
  final String? categoryIcon;
  final double size;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(size * 0.25);
    final url = mediaUrl(imageUrl);
    final fallback = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: AppColors.primaryTint, borderRadius: radius),
      alignment: Alignment.center,
      child: switch (garmentPicture(name: name, icon: icon)) {
        final picture? => Image.asset(picture, width: size * 0.84, height: size * 0.84, fit: BoxFit.contain, excludeFromSemantics: true),
        null => Icon(iconFor(icon: icon, name: name, categoryIcon: categoryIcon), size: size * 0.5, color: AppColors.primary),
      },
    );
    if (url == null) return fallback;
    return ClipRRect(
      borderRadius: radius,
      child: CachedNetworkImage(
        imageUrl: url,
        width: size,
        height: size,
        fit: BoxFit.cover,
        placeholder: (_, _) => fallback,
        errorWidget: (_, _, _) => fallback,
      ),
    );
  }
}
