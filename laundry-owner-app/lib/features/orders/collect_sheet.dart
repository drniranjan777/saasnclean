import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'order_logic.dart';
import 'order_steps.dart';

/// Hand an order over at the counter in one go: take what is due, mark it ready for pickup, mark it collected.
/// Each step is saved on its own, so after a failure "Try again" carries on from there; the payment keeps one
/// request id across retries, so it is never recorded twice. Closes with true when anything was saved.
class CollectSheet extends ConsumerStatefulWidget {
  const CollectSheet({super.key, required this.order});
  final Order order;

  @override
  ConsumerState<CollectSheet> createState() => _CollectSheetState();
}

class _CollectSheetState extends ConsumerState<CollectSheet> {
  Order get o => widget.order;
  late double _due = balanceDue(o);
  late String _status = str(o['status']);
  late String _by = str(o['customerName']).trim();
  String _method = 'cash', _reference = '';
  bool _busy = false;
  bool _paid = false, _ready = false;
  String? _failed, _message; // the step that failed, and why
  String _requestId = newRequestKey();

  static const _methods = {'cash': 'Cash', 'upi': 'UPI', 'card': 'Card'};
  bool get _needsPay => _due > 0 && !_paid;
  bool get _ok => _by.trim().length >= 2 && (!_needsPay || _method == 'cash' || _reference.trim().length >= 4);

  /// The order as it is now: maybe someone else took the payment or handed it over
  Future<Order?> _reload() async {
    try {
      final r = await ref.read(apiProvider).get('/bookings/${o['id']}');
      if (r.saved) return null; // an old copy says nothing about the payment
      final now = fromDetail(r.map);
      final due = balanceDue(now);
      // A different amount due means a payment did land: the next one is a new payment
      if (toPaise(due) != toPaise(_due)) _requestId = newRequestKey();
      _due = due;
      _status = str(now['status']);
      return now;
    } catch (_) {
      return null;
    }
  }

  Future<void> _submit() async {
    if (_busy || !_ok) return;
    setState(() {
      _busy = true;
      _failed = _message = null;
    });
    final api = ref.read(apiProvider);
    final path = '/admin/bookings/${o['id']}';
    var step = 'pay';
    try {
      if (_needsPay) {
        await api.post('$path/payments', {'amount': _due, 'method': _method, if (_method != 'cash') 'reference': _reference.trim(), 'requestId': _requestId});
        if (mounted) setState(() => _paid = true);
      }
      step = 'ready';
      if (_status == 'ready' && !_ready) {
        await api.patch('/bookings/${o['id']}/status', {'status': 'ready_for_pickup'});
        if (mounted) setState(() => _ready = true);
      }
      step = 'collect';
      await api.post('$path/collect', {'collectedBy': _by.trim()});
    } catch (e) {
      final now = await _reload();
      if (!mounted) return;
      if (now?['status'] != 'collected') {
        setState(() {
          _busy = false;
          _failed = step;
          _message = ApiException.from(e).message;
          // A step someone else did counts as done, and one they undid is done again first
          if (now?['status'] == 'ready_for_pickup') _ready = true;
          if (now?['status'] == 'ready') _ready = false;
          if (_paid && _due > 0) _paid = false;
        });
        return;
      }
    }
    if (!mounted) return;
    HapticFeedback.mediumImpact();
    toast(context, '#${o['orderNumber']} collected');
    Navigator.pop(context, true);
  }

  Widget _step(String key, String label, bool done) {
    final bad = _failed == key;
    final color = done ? AppColors.green : (bad ? AppColors.red : AppColors.muted);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(done ? Icons.check_circle_rounded : (bad ? Icons.error_rounded : Icons.circle_outlined), size: 19, color: color),
        const SizedBox(width: 9),
        Expanded(child: Text(bad ? '$label\n$_message' : label, style: context.text.bodyMedium?.copyWith(color: color, fontWeight: FontWeight.w600))),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: !_busy && !_paid && !_ready,
        onPopInvokedWithResult: (popped, _) {
          // Something is already saved: tell the page to load again
          if (!popped && !_busy) Navigator.of(context).pop(true);
        },
        child: SheetFrame(
          title: _needsPay ? 'Collect ${rupees(_due)}' : 'Hand over',
          subtitle: 'Order #${o['orderNumber']}',
          footer: BusyButton(
            label: _failed != null ? 'Try again' : (_needsPay ? 'Collect ${rupees(_due)} & hand over' : 'Hand over'),
            busy: _busy,
            accent: true,
            onPressed: _ok ? _submit : null,
          ),
          children: [
            OrderSummaryBox(o),
            AppField(label: 'Collected by', initial: _by, maxLength: 100, helper: 'The customer, or the person collecting for them.', onChanged: (v) => setState(() => _by = v)),
            if (_needsPay) ...[
              Labeled('Paid by', Segmented<String>(value: _method, options: _methods, onChanged: (v) => _busy ? null : setState(() => _method = v))),
              if (_method != 'cash')
                AppField(
                  key: ValueKey(_method),
                  label: '${_methods[_method]} reference',
                  initial: _reference,
                  maxLength: 60,
                  helper: 'At least 4 characters, e.g. the last digits of the transaction ID.',
                  onChanged: (v) => setState(() => _reference = v),
                ),
            ],
            Column(children: [
              if (_due > 0 || _paid) _step('pay', _paid ? 'Payment taken' : 'Take ${rupees(_due)} by ${_methods[_method]}', _paid),
              if (_status == 'ready' || _ready) _step('ready', 'Mark ready for pickup', _ready),
              _step('collect', 'Mark collected', false),
            ]),
          ],
        ),
      );
}
