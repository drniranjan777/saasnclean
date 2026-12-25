import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'catalogue_data.dart';
import 'cloth_icons.dart';
import 'icon_picker.dart';

const _tones = [Tone.blue, Tone.orange, Tone.sky, Tone.green, Tone.violet, Tone.amber];

/// "#E27D60" → colour; null when it isn't one
Color? hexColor(Object? v) {
  final m = RegExp(r'^#?([0-9a-fA-F]{6})$').firstMatch(str(v).trim());
  return m == null ? null : Color(0xFF000000 | int.parse(m[1]!, radix: 16));
}

/// Item categories with their sub-categories.
class CategoriesScreen extends ConsumerWidget {
  const CategoriesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Categories')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-category',
          onPressed: () => _editCategory(context, ref),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add category'),
        ),
        body: AsyncBody(
          value: ref.watch(categoriesProvider),
          onRefresh: () => ref.refresh(categoriesProvider.future),
          data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), children: [
            if (list.isEmpty) const EmptyState(icon: Icons.category_outlined, title: 'No categories yet', message: 'Add one, e.g. Garments or Curtains, then add items to it.'),
            for (final (i, c) in list.indexed) _card(context, ref, c, _tones[i % _tones.length]),
          ]),
        ),
      );

  Widget _card(BuildContext context, WidgetRef ref, Map<String, dynamic> c, Tone tone) {
    final t = context.text;
    final subs = asList(c['subCategories']);
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 4, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          ClothTile(iconFor(icon: c['icon']), image: c['imageUrl'], size: 54, tone: tone),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(c['name']), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text(subs.isEmpty ? 'No sub-categories' : plural(subs.length, 'sub-category', 'sub-categories'), style: t.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          PopupMenuButton<String>(
            tooltip: 'Options for ${c['name']}',
            icon: const Icon(Icons.more_vert_rounded, color: AppColors.muted),
            onSelected: (v) => v == 'edit' ? _editCategory(context, ref, c) : _delete(context, ref, c),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'edit', child: Text('Edit')),
              PopupMenuItem(value: 'delete', child: Text('Delete', style: TextStyle(color: AppColors.red))),
            ],
          ),
        ]),
        const SizedBox(height: 8),
        Wrap(spacing: 8, children: [
          for (final s in subs)
            ActionChip(
              avatar: hexColor(s['color']) == null ? null : Container(width: 12, height: 12, decoration: BoxDecoration(color: hexColor(s['color']), shape: BoxShape.circle)),
              label: Text(str(s['name'])),
              tooltip: 'Edit ${s['name']}',
              onPressed: () => _subMenu(context, ref, c, s),
            ),
          ActionChip(
            avatar: const Icon(Icons.add_rounded, size: 18, color: AppColors.blue),
            label: const Text('Sub-category', style: TextStyle(color: AppColors.blue, fontWeight: FontWeight.w700)),
            onPressed: () => _editSub(context, ref, c),
          ),
        ]),
      ]),
    );
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, Map<String, dynamic> c) async {
    // The server deletes the category's items with it, so say how many
    int? items;
    try {
      items = toInt((await ref.read(apiProvider).get('/categories/${c['id']}/items', query: {'limit': 1})).map['total']);
    } catch (_) {/* asked without the number */}
    if (!context.mounted) return;
    final ok = await confirm(
      context,
      title: 'Delete ${c['name']}?',
      message: 'Its sub-categories and ${items == null ? 'all its items' : items == 0 ? 'any hidden items' : 'its ${plural(items, 'item')}'} are deleted too, with their prices. This cannot be undone.',
      action: 'Delete',
      danger: true,
    );
    if (ok && context.mounted) await _run(context, ref, () => ref.read(apiProvider).delete('/admin/categories/${c['id']}'), str(c['name']), 'items on orders', 'Category deleted');
  }

  Future<void> _run(BuildContext context, WidgetRef ref, Future<void> Function() call, String name, String users, String done) async {
    try {
      await call();
      if (context.mounted) toast(context, done);
    } catch (e) {
      if (context.mounted) toast(context, deleteProblem(e, name, users), error: true);
    }
    if (context.mounted) ref.invalidate(categoriesProvider);
  }

  Future<void> _editCategory(BuildContext context, WidgetRef ref, [Map<String, dynamic>? c]) async {
    final slug = TextEditingController(text: str(c?['slug']));
    var name = str(c?['name']), icon = str(c?['icon']), image = str(c?['imageUrl']);
    final ok = await showFormSheet(
      context,
      title: c == null ? 'Add category' : 'Edit category',
      fields: (_, set) => [
        AppField(
          label: 'Name',
          hint: 'e.g. Garments',
          initial: name,
          autofocus: c == null,
          onChanged: (v) {
            name = v;
            if (c == null) slug.text = slugOf(v);
          },
        ),
        IconField(value: icon, image: image, auto: iconFor(icon: icon), autoLabel: 'No icon (hanger)', onChanged: (v) => set(() => (icon: icon, image: image) = v)),
        AppField(label: 'Code', controller: slug, helper: 'Filled in from the name. Each category needs its own.'),
      ],
      problem: () => name.trim().isEmpty || slug.text.trim().isEmpty ? 'Enter a name and a code' : null,
      onSave: () async {
        final body = {'name': name.trim(), 'slug': slug.text.trim(), 'icon': icon, 'imageUrl': image.isEmpty ? null : image};
        final api = ref.read(apiProvider);
        await (c == null ? api.post('/admin/categories', body) : api.put('/admin/categories/${c['id']}', body));
        return c == null ? 'Category added' : 'Category saved';
      },
    );
    if (ok && context.mounted) ref.invalidate(categoriesProvider);
  }

  Future<void> _subMenu(BuildContext context, WidgetRef ref, Map<String, dynamic> c, Map<String, dynamic> s) async {
    final what = await showAppSheet<String>(
      context,
      title: str(s['name']),
      subtitle: 'In ${c['name']}',
      builder: (x, _) => [
        Column(children: [
          ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.edit_outlined, color: AppColors.blue), title: const Text('Edit'), onTap: () => Navigator.pop(x, 'edit')),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.delete_outline_rounded, color: AppColors.red),
            title: const Text('Delete', style: TextStyle(color: AppColors.red)),
            onTap: () => Navigator.pop(x, 'delete'),
          ),
        ]),
      ],
    );
    if (what == null || !context.mounted) return;
    if (what == 'edit') return _editSub(context, ref, c, s);
    if (await confirm(context, title: 'Delete ${s['name']}?', message: 'This cannot be undone.', action: 'Delete', danger: true) && context.mounted) {
      await _run(context, ref, () => ref.read(apiProvider).delete('/admin/subcategories/${s['id']}'), str(s['name']), 'items', 'Sub-category deleted');
    }
  }

  Future<void> _editSub(BuildContext context, WidgetRef ref, Map<String, dynamic> c, [Map<String, dynamic>? s]) async {
    const swatches = ['#E8A87C', '#E27D60', '#85CDCA', '#0B44A8', '#00B4FA', '#6A3FC4', '#12855B', '#FF6000'];
    final slug = TextEditingController(text: str(s?['slug']));
    final color = TextEditingController(text: str(s?['color']));
    var name = str(s?['name']);
    final ok = await showFormSheet(
      context,
      title: s == null ? 'Add sub-category' : 'Edit sub-category',
      subtitle: 'In ${c['name']}',
      fields: (x, set) => [
        AppField(
          label: 'Name',
          hint: 'e.g. Woman, Man, Kids',
          initial: name,
          autofocus: s == null,
          onChanged: (v) {
            name = v;
            if (s == null) slug.text = slugOf(v);
          },
        ),
        Labeled(
          'Colour',
          Wrap(spacing: 4, runSpacing: 4, children: [
            for (final h in swatches)
              Semantics(
                button: true,
                selected: color.text.toUpperCase() == h,
                label: 'Colour $h',
                child: InkResponse(
                  onTap: () => set(() => color.text = h),
                  child: SizedBox.square(
                    dimension: 44,
                    child: Center(
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(color: hexColor(h), shape: BoxShape.circle),
                        child: color.text.toUpperCase() == h ? const Icon(Icons.check_rounded, color: Colors.white, size: 20) : null,
                      ),
                    ),
                  ),
                ),
              ),
          ]),
        ),
        AppField(label: 'Colour code (optional)', hint: '#E27D60', controller: color, maxLength: 7, onChanged: (_) => set(() {})),
        AppField(label: 'Code', controller: slug, helper: 'Filled in from the name.'),
      ],
      problem: () {
        if (name.trim().isEmpty || slug.text.trim().isEmpty) return 'Enter a name and a code';
        return color.text.trim().isNotEmpty && hexColor(color.text) == null ? 'Enter a colour like #E27D60, or leave it blank' : null;
      },
      onSave: () async {
        final body = {'name': name.trim(), 'slug': slug.text.trim(), 'color': color.text.trim()};
        final api = ref.read(apiProvider);
        await (s == null ? api.post('/admin/subcategories', {...body, 'categoryId': c['id']}) : api.put('/admin/subcategories/${s['id']}', body));
        return s == null ? 'Sub-category added' : 'Sub-category saved';
      },
    );
    if (ok && context.mounted) ref.invalidate(categoriesProvider);
  }
}
