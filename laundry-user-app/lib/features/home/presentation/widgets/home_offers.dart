import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_theme.dart';
import '../../../../core/utils/format.dart';
import '../../../../core/widgets/ui_kit.dart';
import '../../../catalogue/data/catalogue_models.dart';
import '../../../catalogue/data/catalogue_repository.dart';
import '../../../../core/theme/brand_text.dart';

/// Current promo codes as swipeable tickets; tap one to copy its code. Nothing when there are none.
class HomeOffers extends ConsumerWidget {
  const HomeOffers({super.key});

  static String _terms(Promo p) => [
        if (p.minOrderAmount != null && p.minOrderAmount! > 0) 'On orders above ${rupees(p.minOrderAmount!)}',
        if (p.daysRemaining != null) '${p.daysRemaining} day${p.daysRemaining == 1 ? '' : 's'} left',
      ].join(' · ');

  static void _copy(BuildContext context, Promo p) {
    Clipboard.setData(ClipboardData(text: p.code));
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text('Code ${p.code} copied. Apply it at checkout.')));
  }

  void _showAll(BuildContext context, List<Promo> promos) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.75),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            children: [
              Text('Offers', style: Theme.of(c).textTheme.branded.titleLarge?.copyWith(fontWeight: FontWeight.w800, color: AppColors.secondary)),
              Text('Apply a code at checkout.', style: Theme.of(c).textTheme.branded.bodySmall?.copyWith(color: AppColors.textMuted)),
              for (final p in promos)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _Ticket(
                    promo: p,
                    terms: _terms(p),
                    onTap: () {
                      Navigator.pop(c);
                      _copy(context, p);
                    },
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final promos = ref.watch(promosProvider).value ?? const <Promo>[];
    if (promos.isEmpty) return const SizedBox.shrink();
    final page = MediaQuery.sizeOf(context).width - 32;
    final width = promos.length == 1 ? page : (page * 0.86).clamp(0.0, 340.0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeader(
          'Offers for you',
          action: promos.length > 1 ? 'See all' : null,
          onAction: () => _showAll(context, promos),
          padding: EdgeInsets.fromLTRB(16, promos.length > 1 ? 18 : 26, 8, promos.length > 1 ? 4 : 12),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, p) in promos.take(8).indexed)
                  Container(
                    width: width,
                    margin: EdgeInsets.only(left: i == 0 ? 0 : 12),
                    child: _Ticket(promo: p, terms: _terms(p), onTap: () => _copy(context, p)),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Ticket extends StatelessWidget {
  const _Ticket({required this.promo, required this.terms, required this.onTap});

  final Promo promo;
  final String terms;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme.branded;
    return Semantics(
      button: true,
      hint: 'Copies the code',
      child: AppCard(
        padding: EdgeInsets.zero,
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                width: 92,
                padding: const EdgeInsets.all(8),
                alignment: Alignment.center,
                decoration: const BoxDecoration(gradient: LinearGradient(colors: [AppColors.accentFrom, AppColors.accentTo], begin: Alignment.topLeft, end: Alignment.bottomRight)),
                child: Text(
                  promo.headline.replaceFirst(' ', '\n'),
                  textAlign: TextAlign.center,
                  style: text.titleMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.15),
                ),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(promo.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                      if (terms.isNotEmpty) Text(terms, style: text.bodySmall?.copyWith(color: AppColors.textMuted)),
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(color: AppColors.primaryTint, borderRadius: BorderRadius.circular(8)),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Flexible(
                              child: Text(
                                promo.code,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: text.labelLarge?.copyWith(color: AppColors.primary, fontWeight: FontWeight.w800, letterSpacing: 0.6),
                              ),
                            ),
                            const SizedBox(width: 6),
                            const Icon(Icons.copy_rounded, size: 15, color: AppColors.primary),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
