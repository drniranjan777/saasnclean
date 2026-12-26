import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/api.dart';
import '../theme/app_theme.dart';
import '../theme/brand_text.dart';
import '../utils/format.dart';

/// Shared building blocks, so every screen looks and behaves alike. See also forms.dart (fields, sheets, dialogs).

extension TextX on BuildContext {
  TextTheme get text => Theme.of(this).textTheme.branded;
}

const pagePad = EdgeInsets.fromLTRB(16, 14, 16, 28);

/// White rounded card with a soft shadow; tappable when [onTap] is set.
class AppCard extends StatelessWidget {
  const AppCard({super.key, required this.child, this.padding = const EdgeInsets.all(14), this.onTap, this.color, this.borderColor});

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          boxShadow: const [BoxShadow(color: Color(0x0D062C5A), blurRadius: 14, offset: Offset(0, 4))],
        ),
        child: Material(
          color: color ?? Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: borderColor ?? const Color(0xFFEBEFF7))),
          clipBehavior: Clip.antiAlias,
          child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
        ),
      );
}

/// A card with a title row above its content.
class SectionCard extends StatelessWidget {
  const SectionCard({super.key, required this.title, required this.children, this.trailing, this.subtitle, this.icon});

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Widget? trailing;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => AppCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            if (icon != null) ...[Icon(icon, size: 19, color: AppColors.blue), const SizedBox(width: 8)],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                if (subtitle != null) Text(subtitle!, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              ]),
            ),
            ?trailing,
          ]),
          const SizedBox(height: 10),
          ...children,
        ]),
      );
}

/// Section title between cards, with an optional action on the right.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.action, this.onAction});
  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Row(children: [
          Expanded(child: Text(title, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, fontSize: 15.5, color: AppColors.navy))),
          if (action != null) TextButton(onPressed: onAction, child: Text(action!)) else const SizedBox(height: 40),
        ]),
      );
}

/// Small coloured label: a status, a payment state.
class Pill extends StatelessWidget {
  const Pill(this.label, {super.key, this.tone = Tone.slate, this.icon, this.dot = false, this.onTap});
  final String label;
  final Tone tone;
  final IconData? icon;
  final bool dot;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Material(
        color: tone.tint,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              if (dot) ...[Container(width: 6, height: 6, decoration: BoxDecoration(color: tone.color, shape: BoxShape.circle)), const SizedBox(width: 5)],
              if (icon != null) ...[Icon(icon, size: 13, color: tone.color), const SizedBox(width: 4)],
              Flexible(
                child: Text(label,
                    overflow: TextOverflow.ellipsis, style: context.text.labelMedium?.copyWith(color: tone.color, fontWeight: FontWeight.w700, fontSize: 11.5)),
              ),
            ]),
          ),
        ),
      );
}

/// Icon on a tinted rounded square.
class IconTile extends StatelessWidget {
  const IconTile(this.icon, {super.key, this.tone = Tone.blue, this.size = 42});
  final IconData icon;
  final Tone tone;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: tone.tint, borderRadius: BorderRadius.circular(size * 0.3)),
        child: Icon(icon, color: tone.color, size: size * 0.52),
      );
}

/// Initials in a circle; the same name always gets the same colour.
class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.size = 42});
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    const tones = [Tone.blue, Tone.orange, Tone.sky, Tone.green, Tone.violet, Tone.amber];
    final ini = initials(name);
    final tone = ini.isEmpty ? Tone.slate : tones[name.codeUnits.fold<int>(0, (h, c) => (h * 31 + c) & 0xFFFFFF) % tones.length];
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: tone.tint, shape: BoxShape.circle),
        child: ini.isEmpty
            ? Icon(Icons.person_outline_rounded, color: tone.color, size: size * 0.55)
            : Text(ini, style: context.text.labelLarge?.copyWith(color: tone.color, fontWeight: FontWeight.w800, fontSize: size * 0.34)),
      ),
    );
  }
}

/// Label left, value right (bill lines, details).
class KeyValue extends StatelessWidget {
  const KeyValue(this.label, this.value, {super.key, this.bold = false, this.color});
  final String label;
  final String value;
  final bool bold;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final t = context.text;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Flexible(
          flex: 2,
          child: Text(label, style: bold ? t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy) : t.bodyMedium?.copyWith(color: AppColors.muted)),
        ),
        const SizedBox(width: 14),
        Flexible(
          flex: 3,
          child: Text(value,
              textAlign: TextAlign.right,
              style: (bold ? t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy) : t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)) ?.copyWith(color: color)),
        ),
      ]),
    );
  }
}

/// A figure with its icon; opens what is behind it.
class StatTile extends StatelessWidget {
  const StatTile({super.key, required this.label, required this.value, required this.icon, this.tone = Tone.blue, this.hint, this.onTap});
  final String label;
  final String value;
  final IconData icon;
  final Tone tone;
  final String? hint;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => AppCard(
        onTap: onTap,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            IconTile(icon, tone: tone, size: 36),
            const Spacer(),
            if (onTap != null) const Icon(Icons.chevron_right_rounded, size: 20, color: AppColors.faint),
          ]),
          const SizedBox(height: 10),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(value, style: context.text.titleLarge?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
          ),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
          if (hint != null) Text(hint!, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.faint, fontSize: 11)),
        ]),
      );
}

/// Two (phone) or more (tablet) equal columns whose rows take their tallest child's height.
class TileGrid extends StatelessWidget {
  const TileGrid({super.key, required this.children, this.minWidth = 155, this.gap = 12});
  final List<Widget> children;
  final double minWidth;
  final double gap;

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) {
        final cols = math.max(1, ((box.maxWidth + gap) / (minWidth + gap)).floor());
        return Column(children: [
          for (var i = 0; i < children.length; i += cols)
            Padding(
              padding: EdgeInsets.only(top: i == 0 ? 0 : gap),
              child: IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  for (var c = 0; c < cols; c++) ...[
                    if (c > 0) SizedBox(width: gap),
                    Expanded(child: i + c < children.length ? children[i + c] : const SizedBox()),
                  ],
                ]),
              ),
            ),
        ]);
      });
}

/// Coloured message box inside a page.
class Banner2 extends StatelessWidget {
  const Banner2(this.message, {super.key, this.tone = Tone.amber, this.icon = Icons.info_outline_rounded, this.action, this.onAction});
  final String message;
  final Tone tone;
  final IconData icon;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        decoration: BoxDecoration(color: tone.tint, borderRadius: BorderRadius.circular(12)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 19, color: tone.color),
          const SizedBox(width: 9),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(message, style: context.text.bodySmall?.copyWith(color: tone.color, fontWeight: FontWeight.w600, height: 1.4)),
              if (action != null)
                InkWell(
                  onTap: onAction,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Text(action!, style: context.text.labelLarge?.copyWith(color: tone.color, fontWeight: FontWeight.w800, decoration: TextDecoration.underline)),
                  ),
                ),
            ]),
          ),
        ]),
      );
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action, this.onAction});
  final IconData icon;
  final String title;
  final String? message;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 44),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 84,
            height: 84,
            decoration: const BoxDecoration(color: AppColors.blueTint, shape: BoxShape.circle),
            child: Icon(icon, size: 38, color: AppColors.blue),
          ),
          const SizedBox(height: 16),
          Text(title, textAlign: TextAlign.center, style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
          if (message != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(message!, textAlign: TextAlign.center, style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
            ),
          if (action != null) Padding(padding: const EdgeInsets.only(top: 18), child: FilledButton(onPressed: onAction, child: Text(action!))),
        ]),
      );
}

/// Pulsing grey cards while a list loads.
class SkeletonList extends StatefulWidget {
  const SkeletonList({super.key, this.count = 5, this.height = 92});
  final int count;
  final double height;

  @override
  State<SkeletonList> createState() => _SkeletonListState();
}

class _SkeletonListState extends State<SkeletonList> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900), lowerBound: 0.45)..repeat(reverse: true);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Loading',
        child: FadeTransition(
          opacity: _c,
          child: ListView.separated(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            padding: pagePad,
            itemCount: widget.count,
            separatorBuilder: (_, _) => const SizedBox(height: 12),
            itemBuilder: (_, _) =>
                Container(height: widget.height, decoration: BoxDecoration(color: const Color(0xFFE3E9F4), borderRadius: BorderRadius.circular(16))),
          ),
        ),
      );
}

/// Loading skeleton / error with retry / content for an [AsyncValue]; keeps showing the old data while refreshing.
/// Pull down to refresh when [data] returns a scrollable.
class AsyncBody<T> extends StatelessWidget {
  const AsyncBody({super.key, required this.value, required this.data, required this.onRefresh, this.skeleton});
  final AsyncValue<T> value;
  final Widget Function(T data) data;
  final Future<void> Function() onRefresh;
  final Widget? skeleton;

  @override
  Widget build(BuildContext context) => value.when(
        skipLoadingOnRefresh: true,
        skipLoadingOnReload: false,
        skipError: value.hasValue,
        loading: () => skeleton ?? const SkeletonList(),
        error: (e, _) => Center(
          child: SingleChildScrollView(
            child: EmptyState(icon: Icons.cloud_off_rounded, title: "Couldn't load this", message: ApiException.from(e).message, action: 'Try again', onAction: onRefresh),
          ),
        ),
        data: (d) => RefreshIndicator(onRefresh: onRefresh, color: AppColors.accent, child: data(d)),
      );
}

/// A scrolling page of cards with even gaps, never wider than a comfortable column on tablets. Pull-to-refresh works
/// on it even when it is short. It ends above the phone's own buttons: nothing scrolls behind them.
class PageList extends StatelessWidget {
  const PageList({super.key, required this.children, this.padding = pagePad, this.gap = 12, this.controller});
  final List<Widget> children;
  final EdgeInsets padding;
  final double gap;
  final ScrollController? controller;

  @override
  Widget build(BuildContext context) => SafeArea(
        top: false,
        child: LayoutBuilder(builder: (context, box) {
          final side = math.max(0.0, (box.maxWidth - 760) / 2);
          return ListView.separated(
            controller: controller,
            physics: const AlwaysScrollableScrollPhysics(),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: padding + EdgeInsets.symmetric(horizontal: side),
            itemCount: children.length,
            separatorBuilder: (_, _) => SizedBox(height: gap),
            itemBuilder: (_, i) => children[i],
          );
        }),
      );
}

/// Rounded segmented choice (All / Online / Offline).
class Segmented<T> extends StatelessWidget {
  const Segmented({super.key, required this.value, required this.options, required this.onChanged});
  final T value;
  final Map<T, String> options;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.border)),
        child: Row(children: [
          for (final e in options.entries)
            Expanded(
              child: Semantics(
                selected: e.key == value,
                button: true,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => onChanged(e.key),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 160),
                    height: 36,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: e.key == value ? AppColors.blue : Colors.transparent, borderRadius: BorderRadius.circular(9)),
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(e.value,
                          style: context.text.labelLarge
                              ?.copyWith(color: e.key == value ? Colors.white : AppColors.slate, fontWeight: e.key == value ? FontWeight.w700 : FontWeight.w600)),
                    ),
                  ),
                ),
              ),
            ),
        ]),
      );
}

/// One-line scrolling row of filter chips.
class ChipRow<T> extends StatelessWidget {
  const ChipRow({super.key, required this.value, required this.options, required this.onChanged, this.padding = EdgeInsets.zero});
  final T value;
  final Map<T, String> options;
  final ValueChanged<T> onChanged;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: padding,
        child: Row(children: [
          for (final e in options.entries)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                label: Text(e.value),
                selected: e.key == value,
                onSelected: (_) => onChanged(e.key),
                side: BorderSide(color: e.key == value ? AppColors.blue : AppColors.border),
                labelStyle: context.text.labelLarge?.copyWith(color: e.key == value ? AppColors.blue : AppColors.slate, fontWeight: FontWeight.w700),
              ),
            ),
        ]),
      );
}

/// Search box that reports what was typed after a short pause, and at once on submit or clear.
class SearchBox extends StatefulWidget {
  const SearchBox({super.key, required this.hint, required this.onChanged, this.initial = '', this.trailing, this.autofocus = false});
  final String hint;
  final String initial;
  final ValueChanged<String> onChanged;
  final Widget? trailing;
  final bool autofocus;

  @override
  State<SearchBox> createState() => _SearchBoxState();
}

class _SearchBoxState extends State<SearchBox> {
  late final _text = TextEditingController(text: widget.initial);
  late String _sent = widget.initial;
  int _turn = 0;

  void _send(String v) {
    final q = v.trim();
    if (!mounted || q == _sent) return;
    _sent = q;
    widget.onChanged(q);
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _text,
        autofocus: widget.autofocus,
        textInputAction: TextInputAction.search,
        onChanged: (v) {
          setState(() {});
          final turn = ++_turn;
          Future.delayed(const Duration(milliseconds: 350), () => turn == _turn ? _send(v) : null);
        },
        onSubmitted: _send,
        decoration: InputDecoration(
          hintText: widget.hint,
          prefixIcon: const Icon(Icons.search_rounded, color: AppColors.muted),
          suffixIcon: _text.text.isNotEmpty
              ? IconButton(
                  tooltip: 'Clear',
                  icon: const Icon(Icons.close_rounded, size: 20),
                  onPressed: () => setState(() {
                    _text.clear();
                    _turn++;
                    _send('');
                  }),
                )
              : widget.trailing,
        ),
      );
}

/// Network picture with a quiet fallback.
class NetImage extends StatelessWidget {
  const NetImage(this.path, {super.key, this.size = 48, this.fallback = Icons.image_outlined, this.radius = 12, this.fit = BoxFit.cover});
  final Object? path;
  final double size;
  final IconData fallback;
  final double radius;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    final url = mediaUrl(path);
    final empty = IconTile(fallback, size: size);
    return url == null
        ? empty
        : ClipRRect(
            borderRadius: BorderRadius.circular(radius),
            child: Image.network(url, width: size, height: size, fit: fit, errorBuilder: (_, _, _) => empty),
          );
  }
}
