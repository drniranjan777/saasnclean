import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// ⋮ with Edit and Delete, at the corner of a card.
class EditMenu extends StatelessWidget {
  const EditMenu({super.key, required this.onEdit, required this.onDelete, this.color = AppColors.muted});
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final Color color;

  @override
  Widget build(BuildContext context) => PopupMenuButton<VoidCallback>(
        tooltip: 'Edit or delete',
        icon: Icon(Icons.more_vert_rounded, color: color),
        onSelected: (run) => run(),
        itemBuilder: (_) => [
          PopupMenuItem(value: onEdit, child: const _MenuRow(Icons.edit_outlined, 'Edit', AppColors.text)),
          PopupMenuItem(value: onDelete, child: const _MenuRow(Icons.delete_outline_rounded, 'Delete', AppColors.red)),
        ],
      );
}

class _MenuRow extends StatelessWidget {
  const _MenuRow(this.icon, this.label, this.color);
  final IconData icon;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 20, color: color),
        const SizedBox(width: 12),
        Text(label, style: context.text.bodyMedium?.copyWith(color: color, fontWeight: FontWeight.w600)),
      ]);
}

/// Ask, delete, say so. True when it was deleted.
Future<bool> deleteAfterAsking(BuildContext context, {required String title, required String message, required String done, required Future<void> Function() run}) async {
  if (!await confirm(context, title: title, message: message, action: 'Delete', danger: true)) return false;
  try {
    await run();
    if (context.mounted) toast(context, done);
    return true;
  } catch (e) {
    if (context.mounted) toastError(context, e);
    return false;
  }
}

/// Tappable words that fill in a field.
class Suggestions extends StatelessWidget {
  const Suggestions(this.words, {super.key, required this.onPick});
  final List<String> words;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context) => Wrap(spacing: 8, children: [
        for (final w in words)
          ActionChip(
            label: Text(w),
            labelStyle: context.text.labelMedium?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w700),
            onPressed: () => onPick(w),
          ),
      ]);
}
