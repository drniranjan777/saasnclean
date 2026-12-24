import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';

/// The dashboard's cloth icon library (laundry-admin/src/components/clothIcons.js): items and categories store the key.
/// Garments Material has no icon for are drawn here (24 × 24 paths of M, L, Q and Z).
class ClothIconDef {
  const ClothIconDef(this.key, this.label, this.group, {this.icon, this.art});
  final String key;
  final String label;
  final String group;
  final IconData? icon;
  final String? art;
}

const _shirt = 'M8 3 L3 6 L4.5 11 L7 10 L7 21 L17 21 L17 10 L19.5 11 L21 6 L16 3 L12 7 Z M12 7 L12 21 M12 7 L9 9 L8 3 M12 7 L15 9 L16 3';
const _tee = 'M8 3.5 L2.5 7 L5 11.5 L7 10.3 L7 20.5 L17 20.5 L17 10.3 L19 11.5 L21.5 7 L16 3.5 Q12 8 8 3.5 Z';
const _polo = '$_tee M12 5.8 L12 11 M8 3.5 L10 8 L12 5.8 L14 8 L16 3.5';
const _kurta = 'M8.5 2.5 L4 5 L4.5 13 L7.3 13 L7.3 9 L6 21.5 L18 21.5 L16.7 9 L16.7 13 L19.5 13 L20 5 L15.5 2.5 Q12 5.5 8.5 2.5 Z M12 4 L12 11 M9.5 21.5 L9.8 17 M14.5 21.5 L14.2 17';
const _top = 'M8 3 L6 9 L7.5 12 L6.5 20.5 L17.5 20.5 L16.5 12 L18 9 L16 3 L14.5 3 Q12 9 9.5 3 Z';
const _tank = 'M8.5 3 L8 8 L6 11 L6 21 L18 21 L18 11 L16 8 L15.5 3 L13.8 3 Q12 10 10.2 3 Z';
const _hoodie = 'M8.5 5.5 L4 8 L3 19 L6 19 L7 12 L7 21 L17 21 L17 12 L18 19 L21 19 L20 8 L15.5 5.5 Q12 0 8.5 5.5 Q12 10 15.5 5.5 M9 15 L15 15 L16 18.5 L8 18.5 Z';
const _sweater = 'M8.5 3.5 L4 6 L3 18 L6 18 L7 11 L7 20.5 L17 20.5 L17 11 L18 18 L21 18 L20 6 L15.5 3.5 Q12 7 8.5 3.5 Z M7 12 L9 10 L11 12 L13 10 L15 12 L17 10 M7 18 L17 18';
const _trousers = 'M7 3 L17 3 L18.5 21 L14 21 L12 9 L10 21 L5.5 21 Z M6.8 5.8 L17.2 5.8';
const _jeans = '$_trousers M8.5 5.8 Q9 8.5 6.6 9 M15.5 5.8 Q15 8.5 17.4 9';
const _shorts = 'M6 5 L18 5 L20.5 18 L13.5 18 L12 11 L10.5 18 L3.5 18 Z M5.6 8 L18.4 8';
const _skirt = 'M8 4 L16 4 L16.3 7 L20.5 19 Q12 23 3.5 19 L7.7 7 Z M7.7 7 L16.3 7 M10 9.5 L8.3 18.5 M14 9.5 L15.7 18.5';
const _dress = 'M9 2.5 L8 7 L9.3 11 L5 20.5 Q12 23 19 20.5 L14.7 11 L16 7 L15 2.5 L13.8 2.5 Q12 7.5 10.2 2.5 Z M9.3 11 L14.7 11';
const _gown = 'M9 2 L8.3 6.5 L9.7 10 L3.5 21.5 L20.5 21.5 L14.3 10 L15.7 6.5 L15 2 Q12 6.5 9 2 Z M9.7 10 L14.3 10 M11 12 L9 21.5 M13 12 L15 21.5';
const _lehenga = 'M9 2.5 L8 7.5 L16 7.5 L15 2.5 Q12 5.5 9 2.5 Z M9 10 L15 10 L21 20.5 Q12 23 3 20.5 Z M5 17 Q12 19.5 19 17';
const _saree = 'M10 2.5 L8 6 L8.5 10 L6.5 21.5 L17.5 21.5 L15.5 10 L16 6 L14 2.5 Q12 5 10 2.5 Z M14 2.5 L8.5 10 L15.5 14 M8 13 L16.5 18 M14 2.5 L19 9 L19.5 20 L17.5 21.5';
const _dupatta = 'M5 4 Q12 9 19 4 L20 7 Q17 9 16.5 11 L17.5 20.5 L13.5 20.5 L13.5 10.5 Q8 10 4 7 Z M14.5 18 L16.5 18';
const _jacket = 'M8.5 3 L3.5 6 L3 20 L6 20 L6.8 11 L6.8 21 L17.2 21 L17.2 11 L18 20 L21 20 L20.5 6 L15.5 3 L12 11 Z M12 11 L12 21 M8.5 3 L7.5 8 L12 11 M15.5 3 L16.5 8 L12 11 M9 16.5 L10.3 16.5 M13.7 16.5 L15 16.5';
const _coat = 'M8.5 2.5 L4 5 L3.5 17 L6.3 17 L6.8 10 L6 22 L18 22 L17.2 10 L17.7 17 L20.5 17 L20 5 L15.5 2.5 L12 9 Z M12 9 L12 22 M8.5 2.5 L8 7 L12 9 M15.5 2.5 L16 7 L12 9';
const _vest = 'M8 3 L6 8 L6 19 L10 21 L12 19 L14 21 L18 19 L18 8 L16 3 L12 11 Z M12 11 L12 19 M8.5 15.5 L10 15.5 M14 15.5 L15.5 15.5';
const _boxers = 'M4.5 6 L19.5 6 L20.5 17 L13.5 17.5 L12 13 L10.5 17.5 L3.5 17 Z M4.3 9 L19.7 9';
const _briefs = 'M4 7 L20 7 L19.5 11 Q15 12 13.5 17 L10.5 17 Q9 12 4.5 11 Z';
const _sock = 'M9 3 L16 3 L16 13 Q16 15 14 16.5 L9.5 20 Q6.5 22 5 19 Q4 17 6 15.5 L9 13 Z M9 6.5 L16 6.5';
const _tie = 'M10 3 L14 3 L15 6 L13.5 8 L16 17 L12 21.5 L8 17 L10.5 8 L9 6 Z M10.5 8 L13.5 8';
const _bowTie = 'M10 10 L3.5 6.5 L3.5 17.5 L10 14 Z M14 10 L20.5 6.5 L20.5 17.5 L14 14 Z M10 10 L14 10 L14 14 L10 14 Z';
const _belt = 'M2.5 9 L21.5 9 L21.5 15 L2.5 15 Z M8 7 L14 7 L14 17 L8 17 Z M11 12 L15.5 12 M17.5 12 L18.5 12';
const _cap = 'M4 15 Q4 5.5 12 5.5 Q19 5.5 19 13.5 L22 16.5 Q18 17.5 14 15 Z M12 5.5 L12 4';
const _hat = 'M2 16 Q12 21 22 16 Q19 14.5 17 14.8 L16 6.5 Q12 4.5 8 6.5 L7 14.8 Q5 14.5 2 16 Z M7.2 12.5 Q12 14.5 16.8 12.5';
const _beanie = 'M4.5 15 Q4.5 6 12 6 Q19.5 6 19.5 15 Z M3.5 15 L20.5 15 L20.5 19 L3.5 19 Z M12 6 L10.5 3.5 L13.5 3.5 Z';
const _glove = 'M7 21 L7 13 L3.8 9.5 Q4.5 7.5 6.5 8.8 L8 10 L8 4.5 Q9 3 10 4.5 L10.3 9 L11 3.5 Q12 2 13 3.5 L13 9 L14 4.5 Q15 3 16 4.5 L15.8 10 L16.8 7 Q18 6 18.6 7.5 L17 14 L17 21 Z M7 18 L17 18';
const _shoe = 'M3 8 L3 18 L21 18 L21 15.5 Q20 13.5 16.5 13 L11.5 8.5 L9.5 10 Q6 11 5 8 Z M3 15.5 L21 15.5 M11.5 12.5 L13.3 11 M13.8 14 L15.3 12.4';
const _boot = 'M6 3 L14 3 L14 12.5 Q20.5 13 20.5 18 L20.5 20 L6 20 Z M6 17.5 L20.5 17.5 M6 6 L14 6';
const _heel = 'M3 7 L6 6 Q9 12 14 13.5 Q20 14.5 21 18 L14.5 18 Q9 17 6 12.5 L6 18.5 L4.2 18.5 Z';
const _sandal = 'M3 16 L21 14.5 L21 17 L3 19 Z M6 15.7 L12 8 L18.5 14.7 M12 8 L10 15.4';
const _handbag = 'M4.5 10 L19.5 10 L21 20 L3 20 Z M8 10 Q8 3.5 12 3.5 Q16 3.5 16 10 M10.5 13.5 L13.5 13.5';
const _pillow = 'M4 7 Q12 9 20 7 Q18.5 12 20 17 Q12 15 4 17 Q5.5 12 4 7 Z M8 11 L10 12.5';
const _blanket = 'M4 6 Q4 4 6 4 L18 4 Q20 4 20 6 L20 18 Q20 20 18 20 L6 20 Q4 20 4 18 Z M4 9 L20 9 M4 12 L20 12 M13 12 L13 20';
const _towel = 'M6 3 L18 3 L18 21 L6 21 Z M6 16 L18 16 M6 18.3 L18 18.3 M9.5 3 L9.5 13';
const _rug = 'M5 5 L19 5 L19 19 L5 19 Z M8 8 L16 8 L16 16 L8 16 Z M5 7 L3 7 M5 12 L3 12 M5 17 L3 17 M19 7 L21 7 M19 12 L21 12 M19 17 L21 17';
const _tableCloth = 'M4 7 L20 7 L21.5 16 L18.5 14 L15.5 16.5 L12 14 L8.5 16.5 L5.5 14 L2.5 16 Z M6 15 L6 21 M18 15 L18 21';
const _kids = 'M9 4 L7 8 L9 11.5 L6 18 Q12 20.5 18 18 L15 11.5 L17 8 L15 4 Q12 8 9 4 Z M9 11.5 L15 11.5 M12 14 L12 16.5';

const clothIcons = [
  ClothIconDef('shirt', 'Shirt', 'Tops', art: _shirt),
  ClothIconDef('tshirt', 'T-shirt', 'Tops', art: _tee),
  ClothIconDef('polo', 'Polo', 'Tops', art: _polo),
  ClothIconDef('kurta', 'Kurta / kurti', 'Tops', art: _kurta),
  ClothIconDef('top', 'Top / blouse', 'Tops', art: _top),
  ClothIconDef('tank-top', 'Vest / tank top', 'Tops', art: _tank),
  ClothIconDef('hoodie', 'Hoodie / sweatshirt', 'Tops', art: _hoodie),
  ClothIconDef('sweater', 'Sweater / knitwear', 'Tops', art: _sweater),
  ClothIconDef('trousers', 'Trousers / pants', 'Bottoms', art: _trousers),
  ClothIconDef('jeans', 'Jeans', 'Bottoms', art: _jeans),
  ClothIconDef('shorts', 'Shorts', 'Bottoms', art: _shorts),
  ClothIconDef('skirt', 'Skirt', 'Bottoms', art: _skirt),
  ClothIconDef('dress', 'Dress', 'Dresses & ethnic', art: _dress),
  ClothIconDef('gown', 'Gown', 'Dresses & ethnic', art: _gown),
  ClothIconDef('frock', 'Frock', 'Dresses & ethnic', art: _kids),
  ClothIconDef('lehenga', 'Lehenga', 'Dresses & ethnic', art: _lehenga),
  ClothIconDef('saree', 'Saree', 'Dresses & ethnic', art: _saree),
  ClothIconDef('dupatta', 'Dupatta / stole / fabric', 'Dresses & ethnic', art: _dupatta),
  ClothIconDef('robe', 'Robe / nightwear', 'Dresses & ethnic', art: _coat),
  ClothIconDef('jacket', 'Jacket / blazer', 'Outerwear & formal', art: _jacket),
  ClothIconDef('suit', 'Suit', 'Outerwear & formal', art: _jacket),
  ClothIconDef('coat', 'Long coat', 'Outerwear & formal', art: _coat),
  ClothIconDef('overcoat', 'Sherwani / overcoat', 'Outerwear & formal', art: _coat),
  ClothIconDef('waistcoat', 'Waistcoat', 'Outerwear & formal', art: _vest),
  ClothIconDef('leather-vest', 'Leather jacket / vest', 'Outerwear & formal', art: _vest),
  ClothIconDef('baby', 'Baby clothes', 'Kids & innerwear', icon: Icons.child_friendly_outlined),
  ClothIconDef('kids-dress', 'Kids wear', 'Kids & innerwear', art: _kids),
  ClothIconDef('underwear', 'Innerwear', 'Kids & innerwear', art: _briefs),
  ClothIconDef('boxers', 'Boxers', 'Kids & innerwear', art: _boxers),
  ClothIconDef('socks', 'Socks', 'Kids & innerwear', art: _sock),
  ClothIconDef('tie', 'Tie', 'Accessories', art: _tie),
  ClothIconDef('bow-tie', 'Bow tie', 'Accessories', art: _bowTie),
  ClothIconDef('belt', 'Belt', 'Accessories', art: _belt),
  ClothIconDef('cap', 'Cap', 'Accessories', art: _cap),
  ClothIconDef('hat', 'Hat', 'Accessories', art: _hat),
  ClothIconDef('winter-hat', 'Woollen cap', 'Accessories', art: _beanie),
  ClothIconDef('gloves', 'Gloves', 'Accessories', art: _glove),
  ClothIconDef('winter-gloves', 'Winter gloves', 'Accessories', art: _glove),
  ClothIconDef('soft-toy', 'Soft toy', 'Accessories', icon: Icons.toys_outlined),
  ClothIconDef('shoes', 'Sports shoes', 'Footwear & bags', art: _shoe),
  ClothIconDef('sneakers', 'Sneakers / canvas', 'Footwear & bags', art: _shoe),
  ClothIconDef('boots', 'Boots', 'Footwear & bags', art: _boot),
  ClothIconDef('heels', 'Heels', 'Footwear & bags', art: _heel),
  ClothIconDef('sandals', 'Sandals / slippers', 'Footwear & bags', art: _sandal),
  ClothIconDef('handbag', 'Handbag / purse', 'Footwear & bags', art: _handbag),
  ClothIconDef('backpack', 'Backpack', 'Footwear & bags', icon: Icons.backpack_outlined),
  ClothIconDef('school-bag', 'School bag', 'Footwear & bags', icon: Icons.backpack_outlined),
  ClothIconDef('bag', 'Tote / bag', 'Footwear & bags', icon: Icons.shopping_bag_outlined),
  ClothIconDef('bed', 'Bedsheet', 'Home linen', icon: Icons.bed_outlined),
  ClothIconDef('double-bed', 'Double bedsheet', 'Home linen', icon: Icons.king_bed_outlined),
  ClothIconDef('single-bed', 'Single bedsheet', 'Home linen', icon: Icons.single_bed_outlined),
  ClothIconDef('blanket', 'Blanket / quilt', 'Home linen', art: _blanket),
  ClothIconDef('pillow', 'Pillow / cushion', 'Home linen', art: _pillow),
  ClothIconDef('mattress', 'Mattress', 'Home linen', icon: Icons.airline_seat_flat_outlined),
  ClothIconDef('curtain', 'Curtain', 'Home linen', icon: Icons.curtains_outlined),
  ClothIconDef('door-curtain', 'Door curtain / drape', 'Home linen', icon: Icons.curtains_closed_outlined),
  ClothIconDef('window', 'Window blind', 'Home linen', icon: Icons.blinds_outlined),
  ClothIconDef('towel', 'Towel', 'Home linen', art: _towel),
  ClothIconDef('sofa', 'Sofa cover', 'Home linen', icon: Icons.weekend_outlined),
  ClothIconDef('carpet', 'Carpet / rug', 'Home linen', art: _rug),
  ClothIconDef('table-cloth', 'Table cloth', 'Home linen', art: _tableCloth),
  ClothIconDef('hanger', 'Hanger (general)', 'Services & general', icon: Icons.checkroom_rounded),
  ClothIconDef('clothes', 'Mixed clothes', 'Services & general', icon: Icons.dry_cleaning_outlined),
  ClothIconDef('wash', 'Wash & fold', 'Services & general', icon: Icons.local_laundry_service_outlined),
  ClothIconDef('iron', 'Ironing', 'Services & general', icon: Icons.iron_outlined),
  ClothIconDef('dry-clean', 'Dry clean', 'Services & general', icon: Icons.dry_cleaning_outlined),
];

final _byKey = {for (final i in clothIcons) i.key: i};
ClothIconDef? clothIcon(Object? key) => _byKey[key];

// The first match wins, so specific words go first (the dashboard's NAME_RULES)
final _nameRules = [
  for (final (pattern, key) in const [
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
    ('(double|king|queen).*(bed|sheet)|(bed|sheet).*(double|king|queen)', 'double-bed'),
    ('single.*(bed|sheet)|(bed|sheet).*single', 'single-bed'), ('bed|sheet|linen', 'bed'), ('door curtain|drape', 'door-curtain'),
    ('blind', 'window'), ('curtain', 'curtain'), ('towel|napkin', 'towel'), ('sofa|couch', 'sofa'),
    (r'carpet|\brug\b|\bmat\b|doormat', 'carpet'), ('table ?cloth|table cover|table runner', 'table-cloth'),
    ('baby|infant|romper|onesie|newborn', 'baby'), (r'\bkids?\b|child', 'kids-dress'), ('dry ?clean', 'dry-clean'),
    ('iron|press', 'iron'), ('wash|laundry|fold', 'wash'),
  ])
    (RegExp(pattern, caseSensitive: false), key),
];

String? iconKeyForName(String name) => _nameRules.where((r) => r.$1.hasMatch(name)).firstOrNull?.$2;

/// An item's own icon, else one guessed from its name, else its category's, else a hanger
ClothIconDef iconFor({Object? icon, String name = '', Object? categoryIcon}) =>
    clothIcon(icon) ?? clothIcon(iconKeyForName(name)) ?? clothIcon(categoryIcon) ?? _byKey['hanger']!;

/// The picture of an item or category: its photo when it has one, else its icon on a tinted tile.
class ClothTile extends StatelessWidget {
  const ClothTile(this.def, {super.key, this.image, this.size = 46, this.tone = Tone.blue});
  final ClothIconDef def;
  final Object? image;
  final double size;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    final glyph = size * 0.58;
    final radius = BorderRadius.circular(size * 0.28);
    final tile = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: tone.tint, borderRadius: radius),
      child: def.icon != null
          ? Icon(def.icon, size: glyph, color: tone.color)
          : CustomPaint(size: Size.square(glyph), painter: _ArtPainter(def.art!, tone.color)),
    );
    final url = mediaUrl(image);
    if (url == null) return tile;
    return ClipRRect(borderRadius: radius, child: Image.network(url, width: size, height: size, fit: BoxFit.cover, errorBuilder: (_, _, _) => tile));
  }
}

class _ArtPainter extends CustomPainter {
  const _ArtPainter(this.art, this.color);
  final String art;
  final Color color;

  static final _cache = <String, Path>{};
  static Path _parse(String art) => _cache.putIfAbsent(art, () {
        final path = Path();
        final t = art.split(' ');
        var i = 0;
        double n(String s) => double.parse(s);
        while (i < t.length) {
          final op = t[i][0];
          if (op == 'Z') {
            path.close();
            i++;
            continue;
          }
          final x = n(t[i].substring(1)), y = n(t[i + 1]);
          if (op == 'Q') {
            path.quadraticBezierTo(x, y, n(t[i + 2]), n(t[i + 3]));
            i += 4;
          } else {
            op == 'M' ? path.moveTo(x, y) : path.lineTo(x, y);
            i += 2;
          }
        }
        return path;
      });

  @override
  void paint(Canvas canvas, Size size) {
    final path = _parse(art);
    canvas.scale(size.width / 24);
    canvas.drawPath(
        path,
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..strokeJoin = StrokeJoin.round
          ..strokeCap = StrokeCap.round);
  }

  @override
  bool shouldRepaint(_ArtPainter old) => old.art != art || old.color != color;
}
