import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../shared/garment_picture.dart';
import '../shared/printing.dart';
import '../shared/weight.dart';
import 'bill_controller.dart';
import 'bill_math.dart';
import 'offline_bills.dart';
import 'pos_sheets.dart';


/// New bill for a customer at the counter: 1. tap the clothes, 2. check the bill and pay, 3. print.
class PosScreen extends ConsumerStatefulWidget {
  const PosScreen({super.key});

  @override
  ConsumerState<PosScreen> createState() => _PosScreenState();
}

class _PosScreenState extends ConsumerState<PosScreen> {
  bool _review = false; // the second step

  BillController get _bill => ref.read(billProvider.notifier);

  String _storeName(String id) => str((ref.watch(storesProvider).value ?? const []).where((l) => l['id'] == id).firstOrNull?['name']);

  Future<void> _resume(String storeId) async {
    final id = await pickHeldBill(context, storeId);
    if (id == null || !mounted) return;
    final items = ref.read(posCatalogueProvider(storeId)).value?.items ?? const [];
    final pictures = {for (final i in items) str(i['id']): i['imageUrl'] as String?};
    try {
      await _bill.resume(id, storeId, pictures: pictures);
    } on PosFailure catch (e) {
      if (!mounted) return;
      if (e.code != 'DRAFT_OPEN') return toast(context, e.message, error: true);
      final ok = await confirm(context, title: 'Open it here?', message: 'This bill is open on another screen. If you open it here, it can no longer be changed there.', action: 'Open here');
      if (!ok || !mounted || !await tryPos(context, () => _bill.resume(id, storeId, takeOver: true, pictures: pictures))) return;
    }
    if (mounted) setState(() => _review = true);
  }

  Future<void> _hold() => tryPos(context, () async {
        final n = await _bill.hold();
        if (!mounted) return;
        toast(context, 'Bill #$n is on hold');
        setState(() => _review = false);
      });

  Future<void> _discard() async {
    if (!await confirm(context, title: 'Discard this bill?', message: 'Its garments and customer are removed.', action: 'Discard', danger: true) || !mounted) return;
    if (await tryPos(context, _bill.discard) && mounted) setState(() => _review = false);
  }

  @override
  Widget build(BuildContext context) {
    final storeId = ref.watch(posStoreProvider);
    final b = ref.watch(billProvider);
    if (storeId == null) return const _PickStore();
    final config = ref.watch(posConfigProvider(storeId));
    final catalogue = ref.watch(posCatalogueProvider(storeId));
    final held = (ref.watch(heldBillsProvider(storeId)).value ?? const []).where((r) => r['id'] != b.draft?.id).length;
    final saved = b.saved;
    if (saved?['offline'] case final String id) return _SavedOffline(id, onNew: () { _bill.newBill(); setState(() => _review = false); });
    if (saved != null) return _Saved(saved, onNew: () { _bill.newBill(); setState(() => _review = false); });

    final error = config.hasValue ? catalogue.error : config.error;
    final ready = config.hasValue && catalogue.hasValue;
    return PopScope(
      canPop: !_review,
      onPopInvokedWithResult: (did, _) {
        if (!did) setState(() => _review = false);
      },
      child: Scaffold(
        appBar: AppBar(
          title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_review ? 'Review & pay' : 'New bill'),
            Text([if (b.draft != null) '#${b.draft!.orderNumber}', _storeName(storeId)].where((s) => s.isNotEmpty).join(' · '),
                maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
          ]),
          actions: [
            IconButton(
              tooltip: 'Bills on hold',
              onPressed: b.busy.isEmpty ? () => _resume(storeId) : null,
              icon: Badge(isLabelVisible: held > 0, label: Text('$held'), backgroundColor: AppColors.accentDeep, child: const Icon(Icons.pause_circle_outline_rounded)),
            ),
            if (!b.isEmpty)
              PopupMenuButton<VoidCallback>(
                tooltip: 'More',
                onSelected: (f) => f(),
                itemBuilder: (_) => [
                  PopupMenuItem(value: _hold, child: const Text('Put on hold')),
                  PopupMenuItem(value: _discard, child: const Text('Discard bill', style: TextStyle(color: AppColors.red))),
                ],
              )
            else
              const SizedBox(width: 6),
          ],
          bottom: b.busy.isEmpty ? null : const PreferredSize(preferredSize: Size.fromHeight(3), child: LinearProgressIndicator(minHeight: 3, color: AppColors.accent)),
        ),
        body: !ready
            ? (error != null
                ? EmptyState(
                    icon: Icons.cloud_off_rounded,
                    title: "Couldn't load the price list",
                    message: ApiException.from(error).message,
                    action: 'Try again',
                    onAction: () {
                      ref.invalidate(posConfigProvider(storeId));
                      ref.invalidate(posCatalogueProvider(storeId));
                    })
                : const SkeletonList(height: 110))
            : Column(children: [
                if (b.notice case final n?)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                    child: Banner2(
                      n.message,
                      action: n.closed ? 'Start a new bill' : 'OK',
                      onAction: () async {
                        if (!n.closed) return _bill.dismissNotice();
                        await tryPos(context, _bill.discard);
                        if (mounted) setState(() => _review = false);
                      },
                    ),
                  ),
                Expanded(
                  child: _review
                      ? _Review(config: config.requireValue, items: catalogue.requireValue.items, onAddMore: () => setState(() => _review = false), onHold: _hold)
                      : _Items(storeId: storeId, config: config.requireValue, catalogue: catalogue.requireValue),
                ),
              ]),
        bottomNavigationBar: !ready || b.isEmpty ? null : _Bar(config: config.requireValue, review: _review, onReview: () => setState(() => _review = true)),
      ),
    );
  }
}

/// The owner sees all stores; a bill belongs to one.
class _PickStore extends ConsumerWidget {
  const _PickStore();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stores = ref.watch(storesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('New bill')),
      body: AsyncBody(
        value: stores,
        onRefresh: () async => ref.invalidate(storesProvider),
        data: (list) => PageList(children: [
          Text('Which store is this bill for?', style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
          for (final l in list.where((l) => l['isActive'] != false))
            AppCard(
              onTap: () => ref.read(storeScopeProvider.notifier).pick(str(l['id'])),
              child: Row(children: [
                const IconTile(Icons.storefront_rounded, size: 46),
                const SizedBox(width: 14),
                Expanded(child: Text(str(l['name']), style: context.text.bodyLarge?.copyWith(fontWeight: FontWeight.w700))),
                const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
              ]),
            ),
        ]),
      ),
    );
  }
}

/// The amount and the way forward, always under the thumb
class _Bar extends ConsumerWidget {
  const _Bar({required this.config, required this.review, required this.onReview});
  final Map<String, dynamic> config;
  final bool review;
  final VoidCallback onReview;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = ref.watch(billProvider);
    final t = billTotals(b, config);
    Future<void> save() async {
      final problem = billProblem(b, t, asList(config['services']), istToday());
      if (problem != null) {
        toast(context, problem.message, error: true);
        if (problem.field == 'customer') await chooseCustomer(context, b.storeId!);
        return;
      }
      HapticFeedback.mediumImpact();
      await tryPos(context, () => ref.read(billProvider.notifier).save(config));
    }

    return Container(
      decoration: const BoxDecoration(color: Colors.white, boxShadow: [BoxShadow(color: Color(0x1F062C5A), blurRadius: 20, offset: Offset(0, -4))]),
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: SafeArea(
        top: false,
        child: Row(children: [
          Expanded(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(plural(b.garments.length, 'garment'), style: context.text.bodySmall?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
              FittedBox(child: Text(rupees(fromPaise(t.total)), style: context.text.titleLarge?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy))),
            ]),
          ),
          const SizedBox(width: 12),
          Expanded(
            flex: 2,
            child: review
                ? BusyButton(label: 'Save bill', icon: Icons.check_rounded, accent: true, busy: b.busy == 'save', onPressed: b.busy.isNotEmpty || b.closed ? null : save)
                : FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: AppColors.accent),
                    onPressed: onReview,
                    child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [Flexible(child: Text('Review bill')), SizedBox(width: 6), Icon(Icons.arrow_forward_rounded, size: 20)]),
                  ),
          ),
        ]),
      ),
    );
  }
}

// ---- Step 1: the clothes ----
class _Items extends ConsumerStatefulWidget {
  const _Items({required this.storeId, required this.config, required this.catalogue});
  final String storeId;
  final Map<String, dynamic> config;
  final ({List<Map<String, dynamic>> categories, List<Map<String, dynamic>> items}) catalogue;

  @override
  ConsumerState<_Items> createState() => _ItemsState();
}

class _ItemsState extends ConsumerState<_Items> {
  String? _service;
  String _category = '', _sub = '', _q = ''; // '': all, 'fav': favourites

  late final _services = asList(widget.config['services']);

  @override
  void initState() {
    super.initState();
    _service = str((_services.where((s) => s['isDefault'] == true).firstOrNull ?? _services.firstOrNull)?['id']);
  }

  void _add(Map<String, dynamic> i, double price, [int n = 1]) => tryPos(context, () async {
        HapticFeedback.selectionClick();
        final service = _service!.isEmpty ? null : _service;
        ref.read(billProvider.notifier).add(widget.storeId, [for (var k = 0; k < n; k++) Garment(itemId: str(i['id']), name: str(i['name']), imageUrl: i['imageUrl'] as String?, serviceId: service, price: price)]);
      });

  /// An item priced per kg: ask the weight first
  Future<void> _weigh(Map<String, dynamic> i, double rate, {List<Widget> more = const []}) async {
    final service = _service!.isEmpty ? null : _service;
    final w = await askWeight(context, name: str(i['name']), rate: rate, more: more);
    if (w == null || !mounted) return;
    await tryPos(context, () async {
      HapticFeedback.selectionClick();
      ref.read(billProvider.notifier).add(widget.storeId, [
        Garment(itemId: str(i['id']), name: str(i['name']), imageUrl: i['imageUrl'] as String?, serviceId: service, price: 0, priceEdited: toPaise(w.rate) != toPaise(rate)).weighed(w.kg, w.rate, w.pieces),
      ]);
    });
  }

  @override
  Widget build(BuildContext context) {
    final favourites = ref.watch(favouritesProvider).value ?? const <String>{};
    final garments = ref.watch(billProvider.select((b) => b.garments));
    final service = _services.where((s) => s['id'] == _service).firstOrNull;
    final inBill = <String, int>{};
    for (final g in garments) {
      if (g.serviceId == service?['id'] && g.itemId != null) inBill[g.itemId!] = (inBill[g.itemId!] ?? 0) + 1;
    }
    final all = widget.catalogue.items;
    final shown = _q.isNotEmpty
        ? findItems(all, _q)
        : _category == 'fav'
            ? all.where((i) => favourites.contains(i['id'])).toList()
            : _category.isEmpty
                ? all
                : all.where((i) => i['categoryId'] == _category && (_sub.isEmpty || i['subCategoryId'] == _sub)).toList();
    // Only sub-categories with something to bill; without any, the category's items just show
    final subs = [
      for (final s in asList(widget.catalogue.categories.where((c) => c['id'] == _category).firstOrNull?['subCategories']))
        if (all.any((i) => i['subCategoryId'] == s['id'])) s,
    ];
    // One without a price yet is shown, so that nobody looks for it, but can't be added
    final offered = [
      for (final i in shown)
        if (priceFor(i, service) case final p) if (p != null || priceNotSet(i, service)) (i, p),
    ];
    void notSet(Map<String, dynamic> i) => toast(context, 'The price of ${i['name']} for ${service?['name'] ?? 'this service'} is not set yet. The owner sets it under More, Services.', error: true);

    return Column(children: [
      Container(
        color: Colors.white,
        padding: const EdgeInsets.only(bottom: 8),
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
            child: Row(children: [
              Expanded(child: SearchBox(hint: 'Search shirt, saree…', onChanged: (v) => setState(() => _q = v))),
              const SizedBox(width: 8),
              IconButton.filledTonal(
                tooltip: 'Custom item',
                style: IconButton.styleFrom(minimumSize: const Size(48, 48), backgroundColor: AppColors.accentTint, foregroundColor: AppColors.accentDeep, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                onPressed: () => addCustomGarment(context, (name, price, n) {
                  final s = _service!.isEmpty ? null : _service;
                  ref.read(billProvider.notifier).add(widget.storeId, [for (var k = 0; k < n; k++) Garment(name: name, serviceId: s, price: price, priceEdited: true)]);
                }),
                icon: const Icon(Icons.add_rounded),
              ),
            ]),
          ),
          if (_services.length > 1)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(children: [
                for (final s in _services) _ServiceChip(s, selected: s['id'] == _service, onTap: () => setState(() => _service = str(s['id']))),
              ]),
            ),
          const SizedBox(height: 6),
          ChipRow<String>(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            value: _category,
            options: {'': 'All', 'fav': 'Favourites', for (final c in widget.catalogue.categories) str(c['id']): str(c['name'])},
            onChanged: (v) => setState(() {
              _category = v;
              _sub = '';
            }),
          ),
          if (subs.isNotEmpty) ...[
            const SizedBox(height: 6),
            ChipRow<String>(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              value: _sub,
              options: {'': 'All ${widget.catalogue.categories.firstWhere((c) => c['id'] == _category)['name']}', for (final s in subs) str(s['id']): str(s['name'])},
              onChanged: (v) => setState(() => _sub = v),
            ),
          ],
        ]),
      ),
      const Divider(),
      Expanded(
        child: SafeArea(
          top: false, // above the phone's own buttons
          child: offered.isEmpty
              ? SingleChildScrollView(
                  child: _q.isNotEmpty
                      ? EmptyState(icon: Icons.search_off_rounded, title: 'No item matches “$_q”', message: 'Add it as a custom item with the + button.')
                      : _category == 'fav'
                          ? const EmptyState(icon: Icons.star_outline_rounded, title: 'No favourites yet', message: 'Hold an item for a moment to mark it as a favourite.')
                          : all.isEmpty
                              ? const EmptyState(icon: Icons.category_outlined, title: 'No items yet', message: 'The owner adds categories and items under More, Items. Until then, use the + button for a custom item.')
                              : const EmptyState(icon: Icons.checkroom_rounded, title: 'No items for this service', message: 'Choose another service or category.'),
                )
              : LayoutBuilder(
                  builder: (context, box) {
                    final columns = (box.maxWidth / 125).floor().clamp(2, 8);
                    final scale = MediaQuery.textScalerOf(context).scale(1);
                    return GridView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: columns < 3 && box.maxWidth >= 320 ? 3 : columns, mainAxisSpacing: 10, crossAxisSpacing: 10, mainAxisExtent: 84 + 56 * scale),
                      itemCount: offered.length,
                      itemBuilder: (_, n) {
                        final (i, p) = offered[n];
                        return _ItemTile(
                          item: i,
                          price: p,
                          count: inBill[i['id']] ?? 0,
                          favourite: favourites.contains(i['id']),
                          onTap: () => p == null ? notSet(i) : (perKg(i) ? _weigh(i, p) : _add(i, p)),
                          onHold: () => p == null ? notSet(i) : perKg(i) ? _weigh(i, p, more: [FavouriteRow(str(i['id']))]) : addSeveral(context, ref, i, price: p, service: str(service?['name']), onAdd: (n) => _add(i, p, n)),
                        );
                      },
                    );
                  },
                ),
        ),
      ),
    ]);
  }
}

class _ServiceChip extends StatelessWidget {
  const _ServiceChip(this.s, {required this.selected, required this.onTap});
  final Map<String, dynamic> s;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: Semantics(
          button: true,
          selected: selected,
          child: Material(
            color: selected ? AppColors.blue : AppColors.blueTint,
            borderRadius: BorderRadius.circular(14),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                child: Row(children: [
                  Icon(serviceIcon(s), size: 19, color: selected ? Colors.white : AppColors.blue),
                  const SizedBox(width: 7),
                  Text(str(s['name']), style: context.text.labelLarge?.copyWith(fontWeight: FontWeight.w700, color: selected ? Colors.white : AppColors.navy)),
                ]),
              ),
            ),
          ),
        ),
      );
}

class _ItemTile extends StatelessWidget {
  const _ItemTile({required this.item, required this.price, required this.count, required this.favourite, required this.onTap, required this.onHold});
  final Map<String, dynamic> item;
  final double? price; // null: not set yet
  final int count;
  final bool favourite;
  final VoidCallback onTap;
  final VoidCallback onHold;

  @override
  Widget build(BuildContext context) {
    final on = count > 0;
    return Material(
      color: on ? AppColors.blueTint : Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: on ? AppColors.blue : AppColors.border, width: on ? 1.6 : 1)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        onLongPress: onHold,
        child: Stack(children: [
          Positioned.fill(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(6, 12, 6, 8),
              child: Column(children: [
                GarmentPicture(name: str(item['name']), imageUrl: item['imageUrl'], size: 54),
                const SizedBox(height: 6),
                Expanded(
                  child: Center(
                    child: Text(str(item['name']),
                        textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w600, height: 1.2, fontSize: 12)),
                  ),
                ),
                if (price case final p?)
                  FittedBox(child: Text(priceText(item, p), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)))
                else
                  FittedBox(child: Text('Price not set', style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: Tone.amber.color))),
              ]),
            ),
          ),
          if (favourite) const Positioned(left: 7, top: 7, child: Icon(Icons.star_rounded, size: 16, color: AppColors.accent)),
          if (on)
            Positioned(
              right: 6,
              top: 6,
              child: Container(
                constraints: const BoxConstraints(minWidth: 25),
                height: 25,
                padding: const EdgeInsets.symmetric(horizontal: 6),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: AppColors.accent, borderRadius: BorderRadius.circular(20)),
                child: Text('$count', style: context.text.labelMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              ),
            ),
        ]),
      ),
    );
  }
}

// ---- Step 2: the bill ----
class _Review extends ConsumerWidget {
  const _Review({required this.config, required this.items, required this.onAddMore, required this.onHold});
  final Map<String, dynamic> config;
  final List<Map<String, dynamic>> items;
  final VoidCallback onAddMore;
  final VoidCallback onHold;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = ref.watch(billProvider);
    final bill = ref.read(billProvider.notifier);
    final t = context.text;
    final totals = billTotals(b, config);
    final services = asList(config['services']);
    final groups = <String, List<Garment>>{};
    for (final g in b.garments) {
      (groups[g.kind] ??= []).add(g);
    }
    final (date, time) = b.due;
    final today = istToday();
    void edit(Bill Function(Bill) f) => tryPos(context, () async => bill.edit(f));
    void due(String d, String tm) => edit((b) => b.copyWith(ready: () => (d, d.isEmpty ? '' : tm)));

    if (b.isEmpty) return EmptyState(icon: Icons.shopping_basket_outlined, title: 'The bill is empty', action: 'Add clothes', onAction: onAddMore);
    return PageList(children: [
      // Who
      AppCard(
        borderColor: b.name.isEmpty ? AppColors.accent : null,
        color: b.name.isEmpty ? AppColors.accentTint : null,
        onTap: () => chooseCustomer(context, b.storeId!),
        child: Row(children: [
          b.name.isEmpty ? const IconTile(Icons.person_add_alt_1_rounded, tone: Tone.orange, size: 46) : Avatar(b.name, size: 46),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b.name.isEmpty ? 'Add customer' : b.name, style: t.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 15.5)),
              Text(b.phone.isEmpty ? 'Search by phone or name' : formatPhone(b.phone), style: t.bodySmall?.copyWith(color: AppColors.slate)),
            ]),
          ),
          Text(b.name.isEmpty ? '' : 'Change', style: t.labelLarge?.copyWith(color: AppColors.blue, fontWeight: FontWeight.w800)),
          const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
        ]),
      ),

      // What
      SectionCard(
        title: plural(b.garments.length, 'garment'),
        icon: Icons.checkroom_rounded,
        trailing: TextButton.icon(onPressed: onAddMore, icon: const Icon(Icons.add_rounded, size: 19), label: const Text('Add')),
        children: [
          for (final e in groups.entries)
            _GroupRow(
              key: ValueKey(e.key),
              group: e.value,
              service: str(services.where((s) => s['id'] == e.value.first.serviceId).firstOrNull?['name']),
              onEdit: () => editGarments(context, ref, e.value.first, e.value.length, services: services, item: items.where((i) => i['id'] == e.value.first.itemId).firstOrNull),
              onMore: () => tryPos(context, () async => bill.more(e.value.first)),
              onLess: () => tryPos(context, () async => bill.less(e.key)),
            ),
          Text('Tap a garment to change its price, weight, service, colour or note.', style: t.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11.5)),
        ],
      ),

      // When
      SectionCard(title: 'Ready by', icon: Icons.event_available_rounded, children: [
        Wrap(spacing: 8, runSpacing: 2, children: [
          for (final (n, label) in const [(0, 'Today'), (1, 'Tomorrow'), (2, 'In 2 days'), (3, 'In 3 days')])
            ChoiceChip(label: Text(label), selected: date == addDays(today, n), onSelected: (_) => due(addDays(today, n), time.isEmpty ? '18:00' : time)),
          ChoiceChip(label: const Text('No date'), selected: date.isEmpty, onSelected: (_) => due('', '')),
        ]),
        const SizedBox(height: 12),
        FieldRow([
          DateField(label: 'Date', value: date, min: today, onChanged: (v) => due(v, time.isEmpty ? '18:00' : time)),
          TimeField(label: 'Time', value: time, clearable: true, onChanged: (v) => due(date.isEmpty ? addDays(today, 1) : date, v)),
        ]),
      ]),

      // How it is paid
      SectionCard(title: 'Payment', icon: Icons.payments_outlined, children: [
        TileGrid(minWidth: 130, gap: 8, children: [
          for (final (key, icon) in const [('cod', Icons.payments_rounded), ('upi', Icons.qr_code_2_rounded), ('card', Icons.credit_card_rounded), ('wallet', Icons.schedule_rounded)])
            _PayTile(label: paymentMethods[key]!.$1, icon: icon, selected: b.method == key, onTap: () => edit((b) => b.copyWith(method: key))),
        ]),
        if (b.method == 'upi' || b.method == 'card') ...[
          const SizedBox(height: 12),
          AppField(key: ValueKey('ref${b.no}'), label: 'Reference (optional)', initial: b.reference, hint: 'Transaction number', maxLength: 100, onChanged: (v) => edit((b) => b.copyWith(reference: v))),
        ],
        if (b.method == 'wallet') ...[
          const SizedBox(height: 12),
          AppField(key: ValueKey('adv${b.no}'), label: 'Advance paid now (optional)', initial: b.advance, kind: FieldKind.number, prefix: currencyPrefix, hint: '0', onChanged: (v) => edit((b) => b.copyWith(advance: v))),
        ],
      ]),

      // Discount and note
      SectionCard(title: 'Discount & note', icon: Icons.local_offer_outlined, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(
            child: AppField(key: ValueKey('off${b.no}'), label: 'Discount', initial: b.discount, kind: FieldKind.number, hint: '0', onChanged: (v) => edit((b) => b.copyWith(discount: v))),
          ),
          const SizedBox(width: 10),
          SizedBox(width: 112, child: Segmented<bool>(value: b.percent, options: {false: currencySymbol.trim(), true: '%'}, onChanged: (v) => edit((b) => b.copyWith(percent: v)))),
        ]),
        const SizedBox(height: 12),
        AppField(key: ValueKey('note${b.no}'), label: 'Note for this order', initial: b.note, hint: 'e.g. Handle with care', maxLines: 2, maxLength: 500, onChanged: (v) => edit((b) => b.copyWith(note: v))),
      ]),

      AppCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          KeyValue('Subtotal', rupees(fromPaise(totals.subtotal), exact: true)),
          if (totals.discount > 0) KeyValue(b.percent ? 'Discount (${b.discount}%)' : 'Discount', '− ${rupees(fromPaise(totals.discount), exact: true)}', color: AppColors.green),
          if (totals.tax > 0)
            KeyValue('${storeTax.name} (${totals.rate == totals.rate.roundToDouble() ? totals.rate.toInt() : totals.rate}%${totals.inclusive ? ', included' : ''})', rupees(fromPaise(totals.tax), exact: true)),
          if (totals.roundOff != 0) KeyValue('Round off', rupees(fromPaise(totals.roundOff), exact: true)),
          const Divider(),
          KeyValue('Total', rupees(fromPaise(totals.total), exact: true), bold: true),
          if (b.method == 'wallet') KeyValue('To pay later', rupees(fromPaise((totals.total - toPaise(b.advance)).clamp(0, totals.total)), exact: true), color: AppColors.red),
        ]),
      ),
      PrintButton(
        label: b.printed.isEmpty ? 'Print tags now' : 'Print tags again',
        icon: Icons.sell_rounded,
        size: labelSizeProvider,
        busy: b.busy == 'tags',
        onPrint: b.busy.isNotEmpty || b.closed
            ? null
            : () => tryPos(context, () async {
                  final url = await bill.printTags();
                  if (context.mounted) await openLink(context, url);
                }),
      ),
      OutlinedButton.icon(onPressed: b.busy.isNotEmpty || b.closed ? null : onHold, icon: const Icon(Icons.pause_circle_outline_rounded), label: const Text('Hold bill, serve the next customer')),
    ]);
  }
}

class _GroupRow extends StatelessWidget {
  const _GroupRow({super.key, required this.group, required this.service, required this.onEdit, required this.onMore, required this.onLess});
  final List<Garment> group;
  final String service;
  final VoidCallback onEdit, onMore, onLess;

  @override
  Widget build(BuildContext context) {
    final g = group.first;
    final t = context.text;
    final details = [if (g.kg > 0) weightText(g.kg, g.kgRate, g.pieces), service, g.color, g.size, g.remarks].where((s) => s.isNotEmpty).join(' · ');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Expanded(
          child: InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: onEdit,
            child: Row(children: [
              GarmentPicture(name: g.name, imageUrl: g.imageUrl, size: 44),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(g.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.2)),
                  if (details.isNotEmpty) Text(details, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.bodySmall?.copyWith(color: AppColors.muted, fontSize: 11.5)),
                  Row(children: [
                    Text(rupees(fromPaise(g.amount)), style: t.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: AppColors.blue)),
                    if (g.discount > 0) Text('  ${rupees(g.price)}', style: t.bodySmall?.copyWith(color: AppColors.muted, decoration: TextDecoration.lineThrough)),
                    const SizedBox(width: 4),
                    const Icon(Icons.edit_rounded, size: 13, color: AppColors.blue),
                  ]),
                ]),
              ),
            ]),
          ),
        ),
        const SizedBox(width: 6),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          if (g.kg > 0)
            IconButton(tooltip: 'Remove ${g.name}', onPressed: onLess, icon: const Icon(Icons.delete_outline_rounded, size: 21, color: AppColors.red))
          else
            Stepper2(value: group.length, max: maxGarments, onChanged: (v) => v > group.length ? onMore() : onLess()),
          const SizedBox(height: 3),
          Text(rupees(fromPaise(g.amount * group.length)), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
        ]),
      ]),
    );
  }
}

class _PayTile extends StatelessWidget {
  const _PayTile({required this.label, required this.icon, required this.selected, required this.onTap});
  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: selected,
        child: AppCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
          color: selected ? AppColors.blueTint : null,
          borderColor: selected ? AppColors.blue : null,
          onTap: onTap,
          child: Row(children: [
            Icon(icon, size: 21, color: selected ? AppColors.blue : AppColors.slate),
            const SizedBox(width: 9),
            Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: selected ? AppColors.blue : null))),
            if (selected) const Icon(Icons.check_circle_rounded, size: 19, color: AppColors.blue),
          ]),
        ),
      );
}

// ---- Step 3: saved ----
/// Without internet: it is on the phone, and turns into the usual page once it has been sent
class _SavedOffline extends ConsumerWidget {
  const _SavedOffline(this.id, {required this.onNew});
  final String id;
  final VoidCallback onNew;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final o = ref.watch(offlineBillsProvider.select((l) => l.where((b) => b.id == id).firstOrNull));
    if (o?.state == OfflineState.sent) Future.microtask(() => ref.read(billProvider.notifier).sent(o!));
    final t = context.text;
    final number = str(o?.draft['orderNumber']);
    return Scaffold(
      appBar: AppBar(title: const Text('Bill saved on this phone'), automaticallyImplyLeading: false, leading: IconButton(tooltip: 'Close', onPressed: () { onNew(); context.canPop() ? context.pop() : context.go(Routes.home); }, icon: const Icon(Icons.close_rounded))),
      body: PageList(children: [
        if (o != null)
          AppCard(
            padding: const EdgeInsets.fromLTRB(20, 28, 20, 20),
            child: Column(children: [
              const CircleAvatar(radius: 38, backgroundColor: AppColors.accent, child: Icon(Icons.cloud_off_rounded, color: Colors.white, size: 40)),
              const SizedBox(height: 16),
              Text(rupees(fromPaise(o.total)), style: t.displaySmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              const SizedBox(height: 4),
              Pill(o.order['paymentStatus'] == 'paid' ? 'Paid · ${str(o.order['paymentMethodDetail'])}' : 'Pay later', tone: o.order['paymentStatus'] == 'paid' ? Tone.green : Tone.amber),
              const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Divider()),
              KeyValue('Bill', number.isEmpty ? o.title : '#$number', bold: true),
              KeyValue('Customer', str(o.order['customerName'])),
              KeyValue('Garments', '${o.count}'),
            ]),
          ),
        if (o?.state == OfflineState.refused)
          Banner2(o!.problem, tone: Tone.red, icon: Icons.error_outline_rounded, action: 'Open Offline Bills', onAction: () { onNew(); context.pushReplacement(Routes.offlineBills); })
        else
          Banner2('No internet. The bill is safe on this phone and is sent by itself when the internet is back.${number.isEmpty ? ' It gets its order number then.' : ''} Tags and the invoice can be printed after that. ${number.isEmpty ? 'Until then, keep the clothes together with a note “${o?.title ?? ''}”.' : ''}'.trim(), icon: Icons.cloud_off_rounded),
        FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: AppColors.accent, minimumSize: const Size(0, 54)), onPressed: onNew, icon: const Icon(Icons.add_rounded), label: const Text('Next bill')),
      ]),
    );
  }
}

class _Saved extends ConsumerWidget {
  const _Saved(this.saved, {required this.onNew});
  final Map<String, dynamic> saved;
  final VoidCallback onNew;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final o = asMap(saved['booking']);
    final t = context.text;
    final n = asList(saved['garments']).length;
    final due = validDay(o['estimatedDeliveryDate']);
    final time = timeLabel(o['dueTime']);
    final busy = ref.watch(billProvider.select((b) => b.busy == 'tags'));
    final paid = o['paymentStatus'] == 'paid';
    return Scaffold(
      appBar: AppBar(title: const Text('Bill saved'), automaticallyImplyLeading: false, leading: IconButton(tooltip: 'Close', onPressed: () { onNew(); context.canPop() ? context.pop() : context.go(Routes.home); }, icon: const Icon(Icons.close_rounded))),
      body: PageList(children: [
        AppCard(
          padding: const EdgeInsets.fromLTRB(20, 28, 20, 20),
          child: Column(children: [
            TweenAnimationBuilder<double>(
              tween: Tween(begin: .3, end: 1),
              duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 450),
              curve: Curves.easeOutBack,
              builder: (_, v, child) => Transform.scale(scale: v, child: child),
              child: const CircleAvatar(radius: 38, backgroundColor: AppColors.green, child: Icon(Icons.check_rounded, color: Colors.white, size: 46)),
            ),
            const SizedBox(height: 16),
            Text(rupees(o['total']), style: t.displaySmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
            const SizedBox(height: 4),
            Pill(paid ? 'Paid · ${str(o['paymentMethodDetail'])}' : 'Pay later', tone: paid ? Tone.green : Tone.amber),
            const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Divider()),
            KeyValue('Order', '#${o['orderNumber']}', bold: true),
            KeyValue('Customer', str(o['customerName'])),
            KeyValue('Garments', '$n'),
            KeyValue('Ready by', due.isEmpty ? 'No date' : '${dayWord(due)}${time.isEmpty ? '' : ', $time'}'),
          ]),
        ),
        if (saved['tagNote'] case final String note) Banner2(note),
        if (saved['invoiceId'] != null) PrintButton(label: 'Print invoice', icon: Icons.print_rounded, primary: true, size: paperSizeProvider, onPrint: () => openInvoice(context, ref, str(saved['invoiceId']))),
        if (n > 0)
          PrintButton(
            label: saved['tagsPrinted'] == true ? 'Print tags again' : 'Print tags',
            icon: Icons.sell_rounded,
            size: labelSizeProvider,
            busy: busy,
            onPrint: () => tryPos(context, () async {
              final url = await ref.read(billProvider.notifier).printSavedTags();
              if (context.mounted) await openLink(context, url);
            }),
          ),
        OutlinedButton.icon(
          onPressed: () {
            onNew();
            context.pushReplacement(Routes.order(str(o['id'])));
          },
          icon: const Icon(Icons.open_in_new_rounded, size: 19),
          label: const Text('View order'),
        ),
        const SizedBox(height: 4),
        FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: AppColors.accent, minimumSize: const Size(0, 54)), onPressed: onNew, icon: const Icon(Icons.add_rounded), label: const Text('Next bill')),
      ]),
    );
  }
}
