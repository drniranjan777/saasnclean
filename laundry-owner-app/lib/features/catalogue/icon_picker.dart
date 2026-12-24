import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'cloth_icons.dart';

/// Shows the chosen icon and opens the library. [value] '' = none of its own; [auto] is what is shown then.
class IconField extends StatelessWidget {
  const IconField({super.key, required this.value, required this.auto, required this.autoLabel, required this.onChanged});
  final String value;
  final ClothIconDef auto;
  final String autoLabel;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final own = clothIcon(value);
    return Labeled(
      'Icon',
      Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: AppColors.border)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () async {
            final key = await showSheetWidget<String>(context, _IconLibrary(value: value, auto: auto, autoLabel: autoLabel));
            if (key != null) onChanged(key);
          },
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(children: [
              ClothTile(own ?? auto, size: 44),
              const SizedBox(width: 12),
              Expanded(child: Text(own?.label ?? autoLabel, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w600))),
              const SizedBox(width: 8),
              Text('Change', style: context.text.labelLarge?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w700)),
            ]),
          ),
        ),
      ),
    );
  }
}

class _IconLibrary extends StatefulWidget {
  const _IconLibrary({required this.value, required this.auto, required this.autoLabel});
  final String value;
  final ClothIconDef auto;
  final String autoLabel;

  @override
  State<_IconLibrary> createState() => _IconLibraryState();
}

class _IconLibraryState extends State<_IconLibrary> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final q = _q.toLowerCase();
    final found = clothIcons.where((i) => '${i.label} ${i.key} ${i.group}'.toLowerCase().contains(q)).toList();
    Widget grid(List<Widget> tiles) => TileGrid(minWidth: 88, gap: 8, children: tiles);
    return SheetFrame(title: 'Choose an icon', children: [
      SearchBox(hint: 'Search, e.g. saree, curtain, shoes', onChanged: (v) => setState(() => _q = v)),
      if (q.isEmpty) grid([_tile(context, '', widget.autoLabel, widget.auto)]),
      for (final g in {for (final i in found) i.group}) ...[
        Text(g, style: context.text.labelMedium?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w700)),
        grid([for (final i in found) if (i.group == g) _tile(context, i.key, i.label, i)]),
      ],
      if (found.isEmpty) EmptyState(icon: Icons.search_off_rounded, title: 'No icons match "$_q"'),
    ]);
  }

  Widget _tile(BuildContext context, String key, String label, ClothIconDef def) {
    final on = widget.value == key;
    return Semantics(
      button: true,
      selected: on,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => Navigator.pop(context, key),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 9),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: on ? AppColors.blue : AppColors.border, width: on ? 2 : 1)),
          child: Column(children: [
            ClothTile(def, size: 40),
            const SizedBox(height: 5),
            Text(label, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontSize: 11, height: 1.25)),
          ]),
        ),
      ),
    );
  }
}
