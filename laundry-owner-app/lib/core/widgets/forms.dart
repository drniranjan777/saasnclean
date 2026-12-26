import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api.dart';
import '../theme/app_theme.dart';
import '../utils/format.dart';
import 'kit.dart';

// ---- Messages ----
void toast(BuildContext context, String message, {bool error = false}) {
  if (!context.mounted || message.isEmpty) return;
  final m = ScaffoldMessenger.of(context)..hideCurrentSnackBar();
  m.showSnackBar(SnackBar(
    backgroundColor: error ? AppColors.red : AppColors.navy,
    duration: Duration(seconds: error ? 5 : 3),
    content: Row(children: [
      Icon(error ? Icons.error_outline_rounded : Icons.check_circle_rounded, color: error ? Colors.white : const Color(0xFF63E0A6), size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(message)),
    ]),
  ));
}

void toastError(BuildContext context, Object error) => toast(context, ApiException.from(error).message, error: true);

/// Open a phone call, WhatsApp, or a signed invoice / tag page in its own app.
/// False (and says so) when nothing on the phone can.
Future<bool> openLink(BuildContext context, String url) async {
  var ok = false;
  try {
    ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
  } catch (_) {/* said below */}
  if (!ok && context.mounted) toast(context, "Couldn't open this on your phone", error: true);
  return ok;
}

Future<void> callPhone(BuildContext context, Object? phone) => openLink(context, 'tel:+${waNumber(mobileDigits(phone))}');

// ---- Questions ----
Future<bool> confirm(BuildContext context, {required String title, String? message, String action = 'Yes', bool danger = false}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: message == null ? null : Text(message),
        actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: danger ? FilledButton.styleFrom(backgroundColor: AppColors.red) : null,
            onPressed: () => Navigator.pop(c, true),
            child: Text(action),
          ),
        ],
      ),
    ) ??
    false;

/// Ask for a line of text (a reason, a note). Returns null when cancelled. [min]: fewest characters accepted.
Future<String?> askText(BuildContext context,
    {required String title, String? message, String label = 'Reason', String initial = '', String? hint, String action = 'Continue', int min = 1, int max = 255, bool danger = false}) {
  var value = initial;
  return showAppSheet<String>(
    context,
    title: title,
    builder: (c, set) => [
      if (message != null) Text(message, style: c.text.bodyMedium?.copyWith(color: AppColors.muted)),
      AppField(label: label, initial: initial, hint: hint, maxLines: 3, maxLength: max, autofocus: true, onChanged: (v) => set(() => value = v)),
    ],
    footer: (c, set) => FilledButton(
      style: danger ? FilledButton.styleFrom(backgroundColor: AppColors.red) : null,
      onPressed: value.trim().length < min ? null : () => Navigator.pop(c, value.trim()),
      child: Text(action),
    ),
  );
}

// ---- Bottom sheets ----
/// A sheet with a title, scrolling content and buttons that stay above the keyboard. `set` rebuilds the sheet.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required String title,
  String? subtitle,
  required List<Widget> Function(BuildContext context, StateSetter set) builder,
  Widget Function(BuildContext context, StateSetter set)? footer,
}) =>
    showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true, // above the bottom bar and its + button
      useSafeArea: true,
      constraints: const BoxConstraints(maxWidth: 640),
      builder: (context) => StatefulBuilder(
        builder: (context, set) => SheetFrame(title: title, subtitle: subtitle, footer: footer?.call(context, set), children: builder(context, set)),
      ),
    );

/// Show a stateful sheet widget (one that builds a [SheetFrame]) the same way as [showAppSheet].
Future<T?> showSheetWidget<T>(BuildContext context, Widget sheet) => showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true, // above the bottom bar and its + button
      useSafeArea: true,
      constraints: const BoxConstraints(maxWidth: 640),
      builder: (_) => sheet,
    );

class SheetFrame extends StatelessWidget {
  const SheetFrame({super.key, required this.title, this.subtitle, required this.children, this.footer});
  final String title;
  final String? subtitle;
  final List<Widget> children;
  final Widget? footer;

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(margin: const EdgeInsets.only(top: 10), width: 40, height: 4, decoration: BoxDecoration(color: AppColors.border, borderRadius: BorderRadius.circular(2))),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 8, 6),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(title, style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 18)),
                    if (subtitle != null) Text(subtitle!, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                  ]),
                ),
              ),
              IconButton(tooltip: 'Close', onPressed: () => Navigator.maybePop(context), icon: const Icon(Icons.close_rounded, color: AppColors.muted)),
            ]),
          ),
          Flexible(
            // Clear of the phone's own buttons, which the footer does itself
            child: SafeArea(
              top: false,
              bottom: footer == null,
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 6, 20, 18),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  for (var i = 0; i < children.length; i++) ...[if (i > 0) const SizedBox(height: 14), children[i]],
                ]),
              ),
            ),
          ),
          if (footer != null)
            Container(
              decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.border))),
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 14),
              child: SafeArea(top: false, child: footer!),
            ),
        ]),
      );
}

/// A form in a sheet that saves with [onSave]: shows the error inside the sheet and closes with true when saved.
/// [problem] returns what still stops it (shown only after the first try), or null.
Future<bool> showFormSheet(
  BuildContext context, {
  required String title,
  String? subtitle,
  required List<Widget> Function(BuildContext context, StateSetter set) fields,
  required Future<String?> Function() onSave,
  String? Function()? problem,
  String action = 'Save',
  bool danger = false,
}) async {
  var busy = false;
  String? error;
  final ok = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useRootNavigator: true, // above the bottom bar and its + button
    useSafeArea: true,
    constraints: const BoxConstraints(maxWidth: 640),
    builder: (_) => StatefulBuilder(
      builder: (c, set) => PopScope(
        canPop: !busy,
        child: SheetFrame(
          title: title,
          subtitle: subtitle,
          footer: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (error != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Banner2(error!, tone: Tone.red, icon: Icons.error_outline_rounded)),
            BusyButton(
              label: action,
              busy: busy,
              danger: danger,
              onPressed: () async {
                if (busy) return; // a double tap within one frame
                final p = problem?.call();
                if (p != null) return set(() => error = p);
                set(() {
                  busy = true;
                  error = null;
                });
                try {
                  final message = await onSave();
                  busy = false;
                  if (c.mounted) Navigator.pop(c, true);
                  if (message != null && context.mounted) toast(context, message);
                } catch (e) {
                  busy = false;
                  error = ApiException.from(e).message;
                  if (c.mounted) set(() {});
                }
              },
            ),
          ]),
          children: fields(c, set),
        ),
      ),
    ),
  );
  return ok ?? false;
}

/// Filled button with a spinner while [busy].
class BusyButton extends StatelessWidget {
  const BusyButton({super.key, required this.label, required this.onPressed, this.busy = false, this.danger = false, this.accent = false, this.icon, this.next = false});
  final String label;
  final VoidCallback? onPressed;
  final bool next; // an arrow after the words
  final bool busy;
  final bool danger;
  final bool accent;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => FilledButton(
        style: danger || accent ? FilledButton.styleFrom(backgroundColor: danger ? AppColors.red : AppColors.accent) : null,
        onPressed: busy ? null : onPressed,
        child: busy
            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
            : Row(mainAxisSize: MainAxisSize.min, children: [
                if (icon != null) ...[Icon(icon, size: 19), const SizedBox(width: 7)],
                Flexible(child: Text(label, textAlign: TextAlign.center, maxLines: 2)),
                if (next) ...[const SizedBox(width: 9), const Icon(Icons.arrow_forward_rounded, size: 22)],
              ]),
      );
}

// ---- Fields ----
class Labeled extends StatelessWidget {
  const Labeled(this.label, this.child, {super.key});
  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        Text(label, style: context.text.labelMedium?.copyWith(color: AppColors.slate, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        child,
      ]);
}

enum FieldKind { text, number, weight, integer, phone, email, multiline }

/// Text field with its label above. Keeps its own controller; pass [controller] to change the text from outside.
class AppField extends StatelessWidget {
  const AppField({
    super.key,
    required this.label,
    this.initial = '',
    this.controller,
    this.onChanged,
    this.onSubmitted,
    this.hint,
    this.helper,
    this.kind = FieldKind.text,
    this.maxLines = 1,
    this.maxLength,
    this.prefix,
    this.suffix,
    this.enabled = true,
    this.autofocus = false,
    this.caps = false,
  });

  final String label;
  final String initial;
  final TextEditingController? controller;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final String? hint;
  final String? helper;
  final FieldKind kind;
  final int maxLines;
  final int? maxLength;
  final String? prefix;
  final Widget? suffix;
  final bool enabled;
  final bool autofocus;
  final bool caps;

  @override
  Widget build(BuildContext context) => Labeled(
        label,
        TextFormField(
          controller: controller,
          initialValue: controller == null ? initial : null,
          onChanged: onChanged,
          onFieldSubmitted: onSubmitted,
          enabled: enabled,
          autofocus: autofocus,
          maxLines: maxLines,
          textCapitalization: caps ? TextCapitalization.characters : (kind == FieldKind.text ? TextCapitalization.sentences : TextCapitalization.none),
          keyboardType: switch (kind) {
            FieldKind.number || FieldKind.weight => const TextInputType.numberWithOptions(decimal: true),
            FieldKind.integer => TextInputType.number,
            FieldKind.phone => TextInputType.phone,
            FieldKind.email => TextInputType.emailAddress,
            FieldKind.multiline => TextInputType.multiline,
            FieldKind.text => maxLines > 1 ? TextInputType.multiline : TextInputType.text,
          },
          autocorrect: kind != FieldKind.email,
          inputFormatters: [
            if (kind == FieldKind.number) FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}')),
            if (kind == FieldKind.weight) FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,3}')), // to the gram
            if (kind == FieldKind.integer) FilteringTextInputFormatter.digitsOnly,
            if (kind == FieldKind.phone) ...[
              if (storePhone.dial != '91') const _PhoneBox(),
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(storePhone.digits),
            ],
            if (maxLength != null) LengthLimitingTextInputFormatter(maxLength),
          ],
          decoration: InputDecoration(hintText: hint, helperText: helper, prefixText: prefix, suffixIcon: suffix, fillColor: enabled ? Colors.white : AppColors.bg),
        ),
      );
}

/// A pasted +971… or 0… number loses its prefix
class _PhoneBox extends TextInputFormatter {
  const _PhoneBox();
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final clean = phoneBox(newValue.text);
    return clean == newValue.text ? newValue : TextEditingValue(text: clean, selection: TextSelection.collapsed(offset: clean.length));
  }
}

/// Choice from a short list. [options]: value → text.
class AppDropdown<T> extends StatelessWidget {
  const AppDropdown({super.key, required this.label, required this.value, required this.options, required this.onChanged, this.hint, this.enabled = true});
  final String label;
  final T? value;
  final Map<T, String> options;
  final ValueChanged<T?> onChanged;
  final String? hint;
  final bool enabled;

  @override
  Widget build(BuildContext context) => Labeled(
        label,
        DropdownButtonFormField<T>(
          key: ValueKey((label, value, options.length)),
          initialValue: options.containsKey(value) ? value : null,
          isExpanded: true,
          borderRadius: BorderRadius.circular(12),
          hint: Text(hint ?? 'Choose', style: context.text.bodyMedium?.copyWith(color: AppColors.faint)),
          style: context.text.bodyMedium,
          items: [for (final e in options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
          onChanged: enabled ? onChanged : null,
        ),
      );
}

/// On/off row with an explanation.
class SwitchRow extends StatelessWidget {
  const SwitchRow({super.key, required this.title, required this.value, required this.onChanged, this.subtitle});
  final String title;
  final String? subtitle;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: InkWell(
          onTap: onChanged == null ? null : () => onChanged!(!value),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                  if (subtitle != null) Text(subtitle!, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                ]),
              ),
              const SizedBox(width: 12),
              Switch(value: value, onChanged: onChanged),
            ]),
          ),
        ),
      );
}

class _PickerBox extends StatelessWidget {
  const _PickerBox({required this.label, required this.text, required this.hint, required this.icon, required this.onTap, this.onClear});
  final String label;
  final String text;
  final String hint;
  final IconData icon;
  final VoidCallback? onTap;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) => Labeled(
        label,
        Material(
          color: onTap == null ? AppColors.bg : Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: AppColors.border)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: SizedBox(
              height: 48,
              child: Row(children: [
                const SizedBox(width: 13),
                Icon(icon, size: 19, color: AppColors.muted),
                const SizedBox(width: 9),
                Expanded(
                  child: Text(text.isEmpty ? hint : text,
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(color: text.isEmpty ? AppColors.faint : AppColors.text, fontWeight: FontWeight.w600)),
                ),
                if (onClear != null && text.isNotEmpty) IconButton(tooltip: 'Clear', onPressed: onClear, icon: const Icon(Icons.close_rounded, size: 18)),
              ]),
            ),
          ),
        ),
      );
}

/// Day field. Days are "YYYY-MM-DD" text ('' = none), as the API takes them.
class DateField extends StatelessWidget {
  const DateField({super.key, required this.label, required this.value, required this.onChanged, this.min, this.max, this.clearable = false, this.hint = 'Choose a date', this.enabled = true});
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final String? min;
  final String? max;
  final bool clearable;
  final String hint;
  final bool enabled;

  @override
  Widget build(BuildContext context) => _PickerBox(
        label: label,
        text: value.isEmpty ? '' : dayWord(value),
        hint: hint,
        icon: Icons.calendar_today_rounded,
        onClear: clearable ? () => onChanged('') : null,
        onTap: !enabled
            ? null
            : () async {
                final first = DateTime.parse(min == null || min!.isEmpty ? '2020-01-01' : min!);
                final last = DateTime.parse(max == null || max!.isEmpty ? '2100-12-31' : max!);
                var at = DateTime.parse(value.isEmpty ? istToday() : value);
                if (at.isBefore(first)) at = first;
                if (at.isAfter(last)) at = last;
                final d = await showDatePicker(context: context, initialDate: at, firstDate: first, lastDate: last);
                if (d != null) onChanged(dayOf(d));
              },
      );
}

/// Time field: 24-hour "HH:MM" text ('' = none).
class TimeField extends StatelessWidget {
  const TimeField({super.key, required this.label, required this.value, required this.onChanged, this.clearable = false, this.hint = 'Any time'});
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final bool clearable;
  final String hint;

  @override
  Widget build(BuildContext context) => _PickerBox(
        label: label,
        text: timeLabel(value),
        hint: hint,
        icon: Icons.schedule_rounded,
        onClear: clearable ? () => onChanged('') : null,
        onTap: () async {
          final p = value.split(':');
          final t = await showTimePicker(
              context: context, initialTime: p.length > 1 ? TimeOfDay(hour: int.parse(p[0]), minute: int.parse(p[1])) : const TimeOfDay(hour: 18, minute: 0));
          if (t != null) onChanged('${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}');
        },
      );
}

/// Two fields side by side.
class FieldRow extends StatelessWidget {
  const FieldRow(this.children, {super.key});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (var i = 0; i < children.length; i++) ...[if (i > 0) const SizedBox(width: 12), Expanded(child: children[i])],
      ]);
}

/// − 2 + for quantities.
class Stepper2 extends StatelessWidget {
  const Stepper2({super.key, required this.value, required this.onChanged, this.min = 0, this.max = 999});
  final int value;
  final ValueChanged<int> onChanged;
  final int min;
  final int max;

  @override
  Widget build(BuildContext context) {
    Widget b(IconData icon, String tip, int to, bool on) => IconButton(
          tooltip: tip,
          visualDensity: VisualDensity.compact,
          onPressed: on ? () => onChanged(to) : null,
          icon: Icon(icon, size: 19, color: on ? AppColors.blue : AppColors.faint),
        );
    return Container(
      decoration: BoxDecoration(color: AppColors.blueTint, borderRadius: BorderRadius.circular(11)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        b(Icons.remove_rounded, 'Less', value - 1, value > min),
        ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 24),
          child: Text('$value', textAlign: TextAlign.center, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
        ),
        b(Icons.add_rounded, 'More', value + 1, value < max),
      ]),
    );
  }
}
