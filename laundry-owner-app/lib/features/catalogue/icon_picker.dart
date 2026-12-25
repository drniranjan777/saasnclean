import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'cloth_icons.dart';
import 'icon_upload.dart';

/// A key of the library, and an uploaded picture shown instead of it ('' = none)
typedef IconChoice = ({String icon, String image});

/// Shows the chosen icon and opens the library. [value] '' = none of its own; [auto] is what is shown then.
class IconField extends StatelessWidget {
  const IconField({super.key, required this.value, this.image = '', required this.auto, required this.autoLabel, required this.onChanged});
  final String value;
  final String image;
  final ClothIconDef auto;
  final String autoLabel;
  final ValueChanged<IconChoice> onChanged;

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
            final key = await showSheetWidget<IconChoice>(context, _IconLibrary(value: value, image: image, auto: auto, autoLabel: autoLabel));
            if (key != null) onChanged(key);
          },
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(children: [
              ClothTile(own ?? auto, image: image, size: 44),
              const SizedBox(width: 12),
              Expanded(child: Text(image.isNotEmpty ? 'Your own picture' : own?.label ?? autoLabel, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w600))),
              const SizedBox(width: 8),
              Text('Change', style: context.text.labelLarge?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w700)),
            ]),
          ),
        ),
      ),
    );
  }
}

class _IconLibrary extends ConsumerStatefulWidget {
  const _IconLibrary({required this.value, required this.image, required this.auto, required this.autoLabel});
  final String value;
  final String image;
  final ClothIconDef auto;
  final String autoLabel;

  @override
  ConsumerState<_IconLibrary> createState() => _IconLibraryState();
}

class _IconLibraryState extends ConsumerState<_IconLibrary> {
  String _q = '';
  bool _busy = false;
  String? _error; // in the sheet: a message at the bottom of the screen would be behind it

  Future<void> _upload() async {
    setState(() => _error = null);
    try {
      final image = await uploadIcon(ref, picked: () => mounted ? setState(() => _busy = true) : null);
      if (image != null && mounted) return Navigator.pop(context, (icon: widget.value, image: image));
    } on ApiException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = "Couldn't open your photos";
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final q = _q.toLowerCase();
    final pictures = ref.watch(iconPicturesProvider).value;
    final own = q.isEmpty ? pictures?.own ?? const [] : const <Map<String, dynamic>>[];
    final shared = [for (final i in pictures?.shared ?? const <Map<String, dynamic>>[]) if (str(i['name']).toLowerCase().contains(q)) i];
    final found = clothIcons.where((i) => '${i.label} ${i.key} ${i.group}'.toLowerCase().contains(q)).toList();
    Widget grid(List<Widget> tiles) => TileGrid(minWidth: 88, gap: 8, children: tiles);
    Widget heading(String s) => Text(s, style: context.text.labelMedium?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w700));
    return SheetFrame(title: 'Choose an icon', children: [
      SearchBox(hint: 'Search, e.g. saree, curtain, shoes', onChanged: (v) => setState(() => _q = v)),
      if (q.isEmpty) grid([_tile(context, '', widget.autoLabel, widget.auto)]),
      if (q.isEmpty && pictures?.upload == true) ...[
        OutlinedButton.icon(
          onPressed: _busy ? null : _upload,
          icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.upload_rounded),
          label: Text(_busy ? 'Uploading…' : 'Upload your icon'),
        ),
        Text(iconSizeHelp, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
      ],
      if (_error != null) Banner2(_error!, tone: Tone.red),
      if (own.isNotEmpty) ...[
        heading('Your icons'),
        grid([for (final i in own) _picture(context, i, '')]),
      ],
      if (shared.isNotEmpty) ...[
        heading('More icons'),
        grid([for (final i in shared) _picture(context, i, str(i['name']))]),
      ],
      for (final g in {for (final i in found) i.group}) ...[
        heading(g),
        grid([for (final i in found) if (i.group == g) _tile(context, i.key, i.label, i)]),
      ],
      if (found.isEmpty && shared.isEmpty) EmptyState(icon: Icons.search_off_rounded, title: 'No icons match "$_q"'),
    ]);
  }

  Widget _tile(BuildContext context, String key, String label, ClothIconDef def) =>
      _choice(context, (icon: key, image: ''), label, ClothTile(def, size: 40), widget.image.isEmpty && widget.value == key);

  Widget _picture(BuildContext context, Map<String, dynamic> i, String label) => _choice(context, (icon: widget.value, image: str(i['image'])), label,
      ClothTile(widget.auto, image: i['image'], size: label.isEmpty ? 52 : 40), widget.image == i['image']);

  Widget _choice(BuildContext context, IconChoice choice, String label, Widget picture, bool on) {
    return Semantics(
      button: true,
      selected: on,
      label: label.isEmpty ? 'Your icon' : null,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => Navigator.pop(context, choice),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 9),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: on ? AppColors.blue : AppColors.border, width: on ? 2 : 1)),
          child: Column(children: [
            picture,
            if (label.isNotEmpty) const SizedBox(height: 5),
            if (label.isNotEmpty) Text(label, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontSize: 11, height: 1.25)),
          ]),
        ),
      ),
    );
  }
}
