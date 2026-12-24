import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// Paper for invoices and labels for tags; '' = the store's own setting
const paperSizes = {'': 'Store paper', 'a4': 'A4', 'a5': 'A5', '80mm': 'Thermal 80 mm', '58mm': 'Thermal 58 mm'};
const labelSizes = {'': 'Store label', '50x25': '50 × 25 mm', '50x30': '50 × 30 mm', '40x25': '40 × 25 mm', 'a4': 'A4 sheet (3 × 8)'};

/// The size last chosen on this phone
class PrintSize extends Notifier<String> {
  PrintSize(this.key, this.sizes);
  final String key;
  final Map<String, String> sizes;

  @override
  String build() {
    final v = ref.read(prefsProvider).getString(key) ?? '';
    return sizes.containsKey(v) ? v : '';
  }

  void pick(String v) {
    ref.read(prefsProvider).setString(key, v);
    state = v;
  }
}

final paperSizeProvider = NotifierProvider<PrintSize, String>(() => PrintSize('owner_paper_size', paperSizes));
final labelSizeProvider = NotifierProvider<PrintSize, String>(() => PrintSize('owner_label_size', labelSizes));

/// Open an invoice's print page
Future<void> openInvoice(BuildContext context, WidgetRef ref, String invoiceId) async {
  final size = ref.read(paperSizeProvider);
  try {
    final r = await ref.read(apiProvider).post('/admin/invoices/$invoiceId/link', {if (size.isNotEmpty) 'size': size, 'print': true});
    if (context.mounted) await openLink(context, str(r.map['url']));
  } catch (e) {
    if (context.mounted) toastError(context, e);
  }
}

/// A print button with the size it prints in; tap the size to change it.
class PrintButton extends ConsumerWidget {
  const PrintButton({super.key, required this.label, required this.icon, required this.onPrint, required this.size, this.busy = false, this.primary = false});
  final String label;
  final IconData icon;
  final VoidCallback? onPrint;
  final NotifierProvider<PrintSize, String> size;
  final bool busy;
  final bool primary;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sizes = ref.read(size.notifier).sizes;
    final body = busy
        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4))
        : Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 19), const SizedBox(width: 8), Flexible(child: Text(label, maxLines: 2))]);
    return Row(children: [
      Expanded(child: primary ? FilledButton(onPressed: busy ? null : onPrint, child: body) : OutlinedButton(onPressed: busy ? null : onPrint, child: body)),
      const SizedBox(width: 8),
      PopupMenuButton<String>(
        tooltip: 'Print size',
        initialValue: ref.watch(size),
        onSelected: ref.read(size.notifier).pick,
        itemBuilder: (_) => [for (final e in sizes.entries) PopupMenuItem(value: e.key, child: Text(e.value))],
        child: Container(
          height: 48,
          constraints: const BoxConstraints(maxWidth: 132),
          padding: const EdgeInsets.only(left: 12, right: 6),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.border)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Flexible(child: Text(sizes[ref.watch(size)]!, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w700))),
            const Icon(Icons.arrow_drop_down_rounded, color: AppColors.muted),
          ]),
        ),
      ),
    ]);
  }
}
