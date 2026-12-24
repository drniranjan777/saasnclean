import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';
import 'business_widgets.dart';

/// The customers' list (there is no other): codes that are running now.
final promoCodesProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/promocodes')).list);

class PromoCodesScreen extends ConsumerWidget {
  const PromoCodesScreen({super.key});

  Future<void> _edit(BuildContext context, WidgetRef ref, [Map<String, dynamic>? promo]) async {
    String orBlank(Object? v) => toNum(v) == 0 ? '' : trimNum(v);
    final f = {
      'code': str(promo?['code']),
      'title': str(promo?['title']),
      'description': str(promo?['description']),
      'discountType': promo == null ? 'percentage' : str(promo['discountType']),
      'discountValue': orBlank(promo?['discountValue']),
      'maxDiscount': orBlank(promo?['maxDiscount']),
      'minOrderAmount': orBlank(promo?['minOrderAmount']),
      'validDays': '30',
      'usageLimit': orBlank(promo?['usageLimit']),
      'usagePerUser': promo == null ? '1' : orBlank(promo['usagePerUser']),
    };
    var newOnly = promo?['isNewUserOnly'] == true;
    final ends = parseDate(promo?['validUntil']);
    final oldDay = ends == null ? '' : dayOf(inIndia(ends));
    var untilDay = oldDay;
    final api = ref.read(apiProvider);
    AppField field(String key, String label, {String? hint, String? helper, String? prefix, FieldKind kind = FieldKind.text, int? max, int lines = 1, bool caps = false}) => AppField(
          key: ValueKey(key),
          label: label,
          hint: hint,
          helper: helper,
          prefix: prefix,
          kind: kind,
          maxLength: max,
          maxLines: lines,
          caps: caps,
          initial: f[key]!,
          enabled: key != 'code' || promo == null,
          onChanged: (v) => f[key] = v,
        );
    final saved = await showFormSheet(
      context,
      title: promo == null ? 'New promo code' : 'Edit promo code',
      action: promo == null ? 'Add promo code' : 'Save changes',
      problem: () => promoProblem(f),
      fields: (c, set) {
        final percent = f['discountType'] == 'percentage';
        return [
          field('code', 'Code', hint: 'SUMMER25', caps: true, max: 255, helper: promo == null ? null : "The code itself can't be changed"),
          field('title', 'Title', hint: 'Summer Sale', max: 255),
          Labeled(
              'Discount type', Segmented(value: f['discountType']!, options: {'percentage': 'Percentage (%)', 'flat': 'Flat (${currencySymbol.trim()})'}, onChanged: (v) => set(() => f['discountType'] = v))),
          FieldRow(key: ValueKey('discount-$percent'), [
            field('discountValue', percent ? 'Discount %' : 'Discount $currencySymbol', hint: percent ? '25' : '100', kind: FieldKind.number),
            if (percent) field('maxDiscount', 'Up to $currencySymbol', hint: 'No limit', kind: FieldKind.number),
          ]),
          field('minOrderAmount', 'Minimum order', prefix: currencyPrefix, hint: '0', kind: FieldKind.number),
          if (promo == null)
            field('validDays', 'Valid for (days)', helper: 'Starts now. Empty = 30 days.', kind: FieldKind.integer, max: 4)
          else
            DateField(label: 'Valid until (end of day)', value: untilDay, min: istToday(), onChanged: (v) => set(() => untilDay = v)),
          FieldRow([
            field('usageLimit', 'Total uses', hint: 'Unlimited', kind: FieldKind.integer, max: 8),
            field('usagePerUser', 'Uses per customer', hint: '1', kind: FieldKind.integer, max: 4),
          ]),
          SwitchRow(title: 'New customers only', subtitle: 'Works only on the first order', value: newOnly, onChanged: (v) => set(() => newOnly = v)),
          field('description', 'Description (optional)', lines: 2),
        ];
      },
      onSave: () async {
        // An end date that wasn't touched is left as it is, to the minute
        final body = promoBody(f, newUsersOnly: newOnly, untilDay: promo == null ? null : (untilDay == oldDay ? '' : untilDay));
        promo == null ? await api.post('/admin/promos', body) : await api.put('/admin/promos/${promo['id']}', body);
        return promo == null ? 'Promo code added' : 'Promo code updated';
      },
    );
    if (saved && context.mounted) ref.invalidate(promoCodesProvider);
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, Map<String, dynamic> promo) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete ${str(promo['code'])}?',
      message: "Customers won't be able to use this code any more.",
      done: 'Promo code deleted',
      run: () => ref.read(apiProvider).delete('/admin/promos/${promo['id']}'),
    );
    if (gone && context.mounted) ref.invalidate(promoCodesProvider);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Promo codes')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-promo',
          onPressed: () => _edit(context, ref),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add promo'),
        ),
        body: AsyncBody(
          value: ref.watch(promoCodesProvider),
          onRefresh: () => ref.refresh(promoCodesProvider.future),
          skeleton: const SkeletonList(height: 150),
          data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), children: [
            if (list.isEmpty)
              const EmptyState(icon: Icons.local_offer_outlined, title: 'No promo codes running', message: 'Add a code to give customers a discount at checkout.')
            else
              Text('Codes running now. Expired codes leave this list.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            for (final p in list) _Coupon(p, onEdit: () => _edit(context, ref, p), onDelete: () => _delete(context, ref, p)),
          ]),
        ),
      );
}

class _Coupon extends StatelessWidget {
  const _Coupon(this.promo, {required this.onEdit, required this.onDelete});
  final Map<String, dynamic> promo;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  static const _stub = 92.0;

  @override
  Widget build(BuildContext context) {
    final code = str(promo['code']);
    final status = promoStatus(promo, DateTime.now());
    final live = status == PromoStatus.active;
    final cap = toNum(promo['maxDiscount']);
    final min = toNum(promo['minOrderAmount']);
    final limit = toInt(promo['usageLimit']);
    final left = toInt(promo['daysRemaining']);
    final small = context.text.bodySmall?.copyWith(color: AppColors.muted, height: 1.4);
    Widget notch() => Container(width: 16, height: 16, decoration: const BoxDecoration(color: AppColors.bg, shape: BoxShape.circle));

    return Stack(children: [
      AppCard(
        padding: EdgeInsets.zero,
        onTap: onEdit,
        child: IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Ink(
              width: _stub,
              color: live ? AppColors.accentTint : AppColors.slateTint,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 16),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(discountText(promo), style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: live ? AppColors.accentDeep : AppColors.slate)),
                ),
                Text('OFF', style: context.text.labelLarge?.copyWith(fontWeight: FontWeight.w800, letterSpacing: 2, color: live ? AppColors.accentDeep : AppColors.slate)),
              ]),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 2, 14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(
                      child: Text(code,
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, letterSpacing: 0.6, color: AppColors.navy)),
                    ),
                    IconButton(
                      tooltip: 'Copy code',
                      icon: const Icon(Icons.copy_rounded, size: 18, color: AppColors.blue),
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: code));
                        if (context.mounted) toast(context, '$code copied');
                      },
                    ),
                    EditMenu(onEdit: onEdit, onDelete: onDelete),
                  ]),
                  Padding(
                    padding: const EdgeInsets.only(right: 12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(str(promo['title']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
                      if (str(promo['description']).isNotEmpty) Text(str(promo['description']), maxLines: 2, overflow: TextOverflow.ellipsis, style: small),
                      const SizedBox(height: 8),
                      Wrap(spacing: 6, runSpacing: 6, children: [
                        Pill(status.label, tone: status.tone, dot: true),
                        if (promo['isNewUserOnly'] == true) const Pill('New customers', tone: Tone.violet),
                      ]),
                      const SizedBox(height: 8),
                      Text(
                        [
                          min > 0 ? 'Orders from ${rupees(min)}' : 'Any order',
                          if (cap > 0) 'up to ${rupees(cap)} off',
                        ].join(' · '),
                        style: small,
                      ),
                      Text('Until ${formatDate(promo['validUntil'])}${live && left > 0 ? ' · ${plural(left, 'day')} left' : ''}',
                          style: small?.copyWith(color: live && left <= 3 ? AppColors.amber : null, fontWeight: live && left <= 3 ? FontWeight.w700 : null)),
                      Text('Used ${count(promo['usedCount'])}${limit > 0 ? ' of ${count(limit)}' : ' · no limit'} · ${toInt(promo['usagePerUser'])} per customer', style: small),
                      if (limit > 0)
                        Padding(
                          padding: const EdgeInsets.only(top: 7),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(3),
                            child: LinearProgressIndicator(
                                value: (toInt(promo['usedCount']) / limit).clamp(0, 1).toDouble(), minHeight: 5, color: AppColors.accent, backgroundColor: AppColors.slateTint),
                          ),
                        ),
                    ]),
                  ),
                ]),
              ),
            ),
          ]),
        ),
      ),
      // The tear line: two notches with dashes between them
      Positioned(left: _stub - 8, top: -8, child: notch()),
      Positioned(left: _stub - 8, bottom: -8, child: notch()),
      const Positioned(left: _stub - 0.5, top: 12, bottom: 12, child: IgnorePointer(child: CustomPaint(size: Size(1, double.infinity), painter: _Dashes()))),
    ]);
  }
}

class _Dashes extends CustomPainter {
  const _Dashes();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = const Color(0xFFC9D2E3)
      ..strokeWidth = 1.2;
    for (var y = 0.0; y < size.height; y += 8) {
      canvas.drawLine(Offset(0, y), Offset(0, y + 4), paint);
    }
  }

  @override
  bool shouldRepaint(_Dashes old) => false;
}
