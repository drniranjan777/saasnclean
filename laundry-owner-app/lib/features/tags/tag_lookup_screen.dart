import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api.dart';
import '../../core/router/routes.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../billing/garment_logic.dart';
import '../billing/garment_sheet.dart';
import '../receiving/scan_tag.dart';
import '../shared/garment_picture.dart';

/// Scan or type a garment tag: whose it is, which order, and its stage (which can be changed here).
class TagLookupScreen extends ConsumerStatefulWidget {
  const TagLookupScreen({super.key});

  @override
  ConsumerState<TagLookupScreen> createState() => _TagLookupScreenState();
}

class _TagLookupScreenState extends ConsumerState<TagLookupScreen> {
  final _text = TextEditingController();
  String _tag = '';

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _find(String v) {
    final tag = v.trim().toUpperCase();
    FocusScope.of(context).unfocus();
    if (tag.isEmpty) return;
    ref.invalidate(garmentByTagProvider(tag));
    setState(() {
      _text.text = tag;
      _tag = tag;
    });
  }

  Future<void> _scan() async {
    final code = await scanTag(context);
    if (code != null && mounted) _find(code);
  }

  Future<void> _stage(Map<String, dynamic> g) async {
    final stages = garmentStages.keys.where((s) => s != 'delivered' || can(ref.read(roleProvider), Cap.ordersHandover)).toList();
    final to = await pickStage(context, stages, now: str(g['status']));
    if (to == null || to == g['status'] || !mounted) return;
    try {
      await ref.read(apiProvider).patch('/admin/garments/${g['id']}/status', {'status': to});
      if (mounted) toast(context, '${g['name']} → ${stageLabel(to)}');
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    ref.invalidate(garmentByTagProvider(_tag));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Find a garment')),
        body: PageList(children: [
          AppCard(
            padding: const EdgeInsets.all(18),
            onTap: _scan,
            child: Column(children: [
              const IconTile(Icons.qr_code_scanner_rounded, tone: Tone.orange, size: 64),
              const SizedBox(height: 12),
              Text('Scan the tag', style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text('Point the camera at the code on the garment', textAlign: TextAlign.center, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(child: AppField(label: 'Or type the tag number', controller: _text, hint: 'e.g. NCL-MAIN-1048-002', caps: true, onSubmitted: _find)),
            const SizedBox(width: 10),
            FilledButton(onPressed: () => _find(_text.text), child: const Text('Find')),
          ]),
          if (_tag.isNotEmpty) _result(),
        ]),
      );

  Widget _result() {
    final v = ref.watch(garmentByTagProvider(_tag));
    if (v.hasError && !v.isLoading) {
      return EmptyState(icon: Icons.search_off_rounded, title: 'No garment found', message: '${ApiException.from(v.error!).message}\nA tag of a bill that is not saved yet is under New bill → Bills on hold.');
    }
    if (!v.hasValue) return const Padding(padding: EdgeInsets.all(30), child: Center(child: CircularProgressIndicator()));
    final g = asMap(v.value!['garment']);
    final b = {...asMap(g['booking']), ...asMap(v.value!['booking'])};
    final due = validDay(b['estimatedDeliveryDate']);
    final time = timeLabel(b['dueTime']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AppCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            GarmentPicture(name: str(g['name']), size: 60),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(str(g['name']), style: context.text.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                Text(str(g['tagNumber']), style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
                const SizedBox(height: 6),
                Pill(stageLabel(g['status']), tone: stageTone(g['status']), dot: true),
              ]),
            ),
          ]),
          const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Divider()),
          KeyValue('Order', '#${b['orderNumber']}'),
          KeyValue('Customer', str(b['customerName']).isEmpty ? 'Not given' : str(b['customerName'])),
          if (str(asMap(b['location'])['name']).isNotEmpty) KeyValue('Store', str(asMap(b['location'])['name'])),
          if (str(g['serviceName']).isNotEmpty) KeyValue('Service', str(g['serviceName'])),
          if (garmentDetails(g).isNotEmpty) KeyValue('Details', garmentDetails(g)),
          KeyValue('Due', due.isEmpty ? 'No due date' : '${dayWord(due)}${time.isEmpty ? '' : ', $time'}'),
          const SizedBox(height: 12),
          Row(children: [
            if (g['status'] != 'delivered') ...[
              Expanded(child: OutlinedButton(onPressed: () => _stage(g), child: const Text('Change stage'))),
              const SizedBox(width: 10),
            ],
            Expanded(child: FilledButton(onPressed: () => context.push(Routes.order(str(b['id'] ?? g['bookingId']))), child: const Text('Open order'))),
          ]),
        ]),
      ),
      const SizedBox(height: 12),
      SectionCard(title: 'History', icon: Icons.history_rounded, children: [GarmentEvents(asList(v.value!['events']))]),
    ]);
  }
}
