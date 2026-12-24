import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../catalogue/price_list_page.dart';

/// Pickups a day in each time slot at one store: blank = the slot's default, 0 = closed here.
class SlotsPage extends ConsumerStatefulWidget {
  const SlotsPage({super.key, required this.store});
  final Map<String, dynamic> store;

  @override
  ConsumerState<SlotsPage> createState() => _SlotsPageState();
}

class _SlotsPageState extends ConsumerState<SlotsPage> {
  List<Map<String, dynamic>>? _slots;
  final _texts = <String, TextEditingController>{};
  Object? _error;
  bool _busy = false, _leaving = false;

  String get _path => '/admin/locations/${widget.store['id']}/time-slots';
  static String _saved(Map<String, dynamic> s) => s['maxBookings'] == null ? '' : '${toInt(s['maxBookings'])}';
  String _typed(Map<String, dynamic> s) => _texts[s['timeSlotId']]!.text;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _texts.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final slots = asList((await ref.read(apiProvider).get(_path)).map['slots']);
      if (!mounted) return;
      setState(() {
        for (final s in slots) {
          (_texts[str(s['timeSlotId'])] ??= TextEditingController()).text = _saved(s);
        }
        _slots = slots;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _save(List<Map<String, dynamic>> changed) async {
    setState(() => _busy = true);
    try {
      await ref.read(apiProvider).put(_path, {
        'slots': [for (final s in changed) {'timeSlotId': s['timeSlotId'], 'maxBookings': _typed(s).isEmpty ? null : int.parse(_typed(s))}],
      });
      if (!mounted) return;
      toast(context, 'Saved ${plural(changed.length, 'slot')} for ${widget.store['name']}');
      Navigator.pop(context);
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      toastError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final slots = _slots;
    final changed = [for (final s in slots ?? const <Map<String, dynamic>>[]) if (_typed(s) != _saved(s)) s];
    final tooMany = changed.any((s) => (int.tryParse(_typed(s)) ?? 0) > 10000);
    return PopScope(
      canPop: _leaving || (changed.isEmpty && !_busy),
      onPopInvokedWithResult: (done, _) async {
        if (done || _busy) return;
        if (!await confirm(context, title: 'Leave without saving?', message: 'Your changes will be lost.', action: 'Leave', danger: true) || !mounted) return;
        setState(() => _leaving = true);
        WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? Navigator.pop(this.context) : null);
      },
      child: Scaffold(
        appBar: AppBar(title: Text('Pickup slots at ${widget.store['name']}')),
        body: slots == null
            ? (_error == null
                ? const SkeletonList(height: 72)
                : Center(child: EmptyState(icon: Icons.cloud_off_rounded, title: "Couldn't load the slots", message: ApiException.from(_error!).message, action: 'Try again', onAction: _load)))
            : PageList(gap: 10, children: [
                Text('How many pickups each slot takes per day at this store. Blank uses the default; 0 closes the slot here.', style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                if (slots.isEmpty) const EmptyState(icon: Icons.schedule_rounded, title: 'No pickup slots yet', message: 'Add time slots on the Schedule pickup page.'),
                for (final s in slots) _row(context, s),
              ]),
        bottomNavigationBar: slots == null || slots.isEmpty
            ? null
            : SaveBar(
                note: tooMany ? '10,000 a day at most' : (changed.isEmpty ? 'Nothing changed yet' : plural(changed.length, 'unsaved change')),
                label: 'Save slots',
                busy: _busy,
                onSave: changed.isEmpty || tooMany ? null : () => _save(changed),
              ),
      ),
    );
  }

  Widget _row(BuildContext context, Map<String, dynamic> s) {
    final t = context.text;
    final typed = _typed(s);
    final closed = typed.isNotEmpty && int.tryParse(typed) == 0;
    final about = [
      closed ? 'Closed at this store' : (typed.isEmpty ? 'Default: ${count(s['baseMaxBookings'])} a day' : 'Own limit (default ${count(s['baseMaxBookings'])})'),
      if (s['isActive'] == false) 'slot is off',
    ].join(' · ');
    return AppCard(
      key: ValueKey(s['timeSlotId']),
      padding: const EdgeInsets.fromLTRB(14, 8, 10, 8),
      borderColor: typed != _saved(s) ? AppColors.blue : null,
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(str(s['label']), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: closed ? AppColors.muted : AppColors.text)),
            Text(about, style: t.bodySmall?.copyWith(color: closed ? AppColors.red : AppColors.muted)),
          ]),
        ),
        if (typed.isNotEmpty)
          IconButton(
            tooltip: 'Use the default',
            onPressed: () => setState(() => _texts[s['timeSlotId']]!.clear()),
            icon: const Icon(Icons.restart_alt_rounded, color: AppColors.muted, size: 21),
          )
        else
          const SizedBox(width: 8),
        SizedBox(
          width: 84,
          child: Semantics(
            label: 'Pickups a day, ${s['label']}',
            child: TextField(
              controller: _texts[s['timeSlotId']],
              onChanged: (_) => setState(() {}),
              textAlign: TextAlign.center,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(5)],
              style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
              decoration: InputDecoration(hintText: '${toInt(s['baseMaxBookings'])}'),
            ),
          ),
        ),
      ]),
    );
  }
}
