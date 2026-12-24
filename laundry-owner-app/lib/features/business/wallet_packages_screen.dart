import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';
import 'business_widgets.dart';

final walletPackagesProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/wallet/packages')).list);

/// Prepaid offers customers can buy: pay X, get Y in the wallet.
class WalletPackagesScreen extends ConsumerWidget {
  const WalletPackagesScreen({super.key});

  Future<void> _edit(BuildContext context, WidgetRef ref, [Map<String, dynamic>? pkg]) async {
    var name = str(pkg?['name']);
    var pay = trimNum(pkg?['payAmount']);
    var credit = trimNum(pkg?['creditAmount']);
    var description = str(pkg?['description']);
    final api = ref.read(apiProvider);
    final saved = await showFormSheet(
      context,
      title: pkg == null ? 'New package' : 'Edit package',
      action: pkg == null ? 'Add package' : 'Save changes',
      problem: () => packageProblem(name, pay, credit),
      fields: (c, set) => [
        AppField(label: 'Package name', hint: 'Value Pack', initial: name, maxLength: 255, onChanged: (v) => name = v),
        FieldRow([
          AppField(label: 'Customer pays', prefix: currencyPrefix, hint: '500', initial: pay, kind: FieldKind.number, onChanged: (v) => set(() => pay = v)),
          AppField(label: 'Customer gets', prefix: currencyPrefix, hint: '600', initial: credit, kind: FieldKind.number, onChanged: (v) => set(() => credit = v)),
        ]),
        if (toPaise(pay) > 0 && toPaise(credit) > 0)
          bonusPaise(pay, credit) < 0
              ? const Banner2("The customer can't get less than they pay", tone: Tone.red, icon: Icons.error_outline_rounded)
              : Banner2('Bonus: ${rupees(fromPaise(bonusPaise(pay, credit)))} extra (${bonusPercent(pay, credit)}%)', tone: Tone.green, icon: Icons.card_giftcard_rounded),
        AppField(key: const ValueKey('about'), label: 'Description (optional)', initial: description, maxLength: 255, maxLines: 2, onChanged: (v) => description = v),
      ],
      onSave: () async {
        final body = {'name': name.trim(), 'payAmount': toNum(pay), 'creditAmount': toNum(credit), 'description': description.trim()};
        pkg == null ? await api.post('/admin/packages', body) : await api.put('/admin/packages/${pkg['id']}', body);
        return pkg == null ? 'Package added' : 'Package updated';
      },
    );
    if (saved && context.mounted) ref.invalidate(walletPackagesProvider);
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, Map<String, dynamic> pkg) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete ${str(pkg['name'])}?',
      message: "Customers won't be able to buy this package any more.",
      done: 'Package deleted',
      run: () => ref.read(apiProvider).delete('/admin/packages/${pkg['id']}'),
    );
    if (gone && context.mounted) ref.invalidate(walletPackagesProvider);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Wallet packages')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-package',
          onPressed: () => _edit(context, ref),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add package'),
        ),
        body: AsyncBody(
          value: ref.watch(walletPackagesProvider),
          onRefresh: () => ref.refresh(walletPackagesProvider.future),
          skeleton: const SkeletonList(count: 4, height: 150),
          data: (list) {
            final best = list.fold(0, (m, p) => m > bonusPercent(p['payAmount'], p['creditAmount']) ? m : bonusPercent(p['payAmount'], p['creditAmount']));
            return PageList(padding: pagePad.copyWith(bottom: 96), children: [
              if (list.isEmpty)
                const EmptyState(icon: Icons.wallet_giftcard_rounded, title: 'No packages yet', message: 'Offer extra wallet money when customers pay in advance.')
              else
                Text('Customers buy these in the app and pay for orders from their wallet.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
              for (final p in list)
                _PackageCard(
                  p,
                  best: list.length > 1 && best > 0 && bonusPercent(p['payAmount'], p['creditAmount']) == best,
                  onEdit: () => _edit(context, ref, p),
                  onDelete: () => _delete(context, ref, p),
                ),
            ]);
          },
        ),
      );
}

class _PackageCard extends StatelessWidget {
  const _PackageCard(this.pkg, {required this.best, required this.onEdit, required this.onDelete});
  final Map<String, dynamic> pkg;
  final bool best;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  Widget _amount(BuildContext context, String label, Object? value, {bool big = false}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: context.text.labelMedium?.copyWith(color: const Color(0xFFD5E3FF), fontWeight: FontWeight.w600)),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(rupees(value), style: context.text.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, fontSize: big ? 28 : 22)),
        ),
      ]);

  @override
  Widget build(BuildContext context) {
    final bonus = bonusPaise(pkg['payAmount'], pkg['creditAmount']);
    final about = str(pkg['description']);
    return AppCard(
      padding: EdgeInsets.zero,
      onTap: onEdit,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Ink(
          decoration: const BoxDecoration(gradient: AppColors.heroGradient),
          padding: const EdgeInsets.fromLTRB(16, 6, 4, 16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(
                child: Text(str(pkg['name']),
                    maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.titleSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              ),
              if (best) const Padding(padding: EdgeInsets.only(left: 8), child: Pill('Best value', tone: Tone.orange, icon: Icons.star_rounded)),
              EditMenu(onEdit: onEdit, onDelete: onDelete, color: Colors.white),
            ]),
            Row(children: [
              Expanded(flex: 4, child: _amount(context, 'Pay', pkg['payAmount'])),
              const Padding(padding: EdgeInsets.symmetric(horizontal: 10), child: Icon(Icons.arrow_forward_rounded, color: Color(0xFF9FC4FF))),
              Expanded(flex: 5, child: _amount(context, 'Get in wallet', pkg['creditAmount'], big: true)),
              const SizedBox(width: 12),
            ]),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
          child: Wrap(spacing: 10, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            bonus > 0
                ? Pill('${rupees(fromPaise(bonus))} extra · ${bonusPercent(pkg['payAmount'], pkg['creditAmount'])}%', tone: Tone.green, icon: Icons.card_giftcard_rounded)
                : const Pill('No bonus'),
            if (about.isNotEmpty) Text(about, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
        ),
      ]),
    );
  }
}
