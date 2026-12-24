import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import 'business_rules.dart';
import 'business_widgets.dart';
import 'customer_picker.dart';
import 'wallet_history.dart';

final _balanceProvider = FutureProvider.autoDispose.family<double, String>(
    (ref, id) async => toNum(asMap((await ref.watch(apiProvider).get('/admin/users/$id')).map['stats'])['walletBalance']));

enum _Mode { credit, many, debit }

/// Give wallet money to one customer or to many, or take back a credit given by mistake.
class WalletCreditsScreen extends ConsumerStatefulWidget {
  const WalletCreditsScreen({super.key});

  @override
  ConsumerState<WalletCreditsScreen> createState() => _WalletCreditsScreenState();
}

class _WalletCreditsScreenState extends ConsumerState<WalletCreditsScreen> {
  static const _unsureText = "We didn't hear back from the server, so this may already have gone through. Check the history below before you send it again.";

  final _amount = TextEditingController();
  final _reason = TextEditingController();
  final _days = TextEditingController(text: '7');
  var _mode = _Mode.credit;
  String _target = 'all';
  String _from = '';
  String _to = '';
  Map<String, dynamic>? _customer;
  bool _checking = false;
  bool _unsure = false; // the last request may or may not have been carried out

  bool get _debit => _mode == _Mode.debit;
  bool get _many => _mode == _Mode.many;
  String get _customerName => str(_customer?['name']).isEmpty ? 'Unnamed' : str(_customer?['name']);
  int get _daysJoined => int.tryParse(_days.text) == null || int.parse(_days.text) < 1 ? 7 : int.parse(_days.text);

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    _days.dispose();
    super.dispose();
  }

  String? _problem() {
    if (!_many && _customer == null) return 'Choose a customer';
    if (_many && _target == 'by_date') {
      if (_from.isEmpty || _to.isEmpty) return 'Choose both dates';
      if (_from.compareTo(_to) > 0) return 'The first date must be before the last date';
    }
    return walletProblem(amount: _amount.text, reason: _reason.text);
  }

  /// How many customers the offer reaches. The same dates as the server, but blocked customers are counted too (the
  /// server skips them), so it is "up to".
  Future<int> _reach(Api api) async {
    final from = switch (_target) {
      'new_users' => DateTime.now().toUtc().subtract(Duration(days: _daysJoined)).toIso8601String(),
      'by_date' => _from,
      _ => '',
    };
    final res = await api.get('/admin/users', query: {'role': 'customer', 'limit': 1, 'fromDate': from, 'toDate': _target == 'by_date' ? _to : ''});
    return toInt(res.map['total']);
  }

  Future<void> _submit() async {
    if (_checking) return;
    FocusScope.of(context).unfocus();
    final p = _problem();
    if (p != null) return toast(context, p, error: true);

    // Look up the figures shown in the question: the balance now, or how many customers
    final api = ref.read(apiProvider);
    var balance = 0.0;
    var people = 0;
    setState(() => _checking = true);
    try {
      if (_many) {
        people = await _reach(api);
      } else {
        balance = await ref.refresh(_balanceProvider(str(_customer!['id'])).future);
      }
    } catch (e) {
      if (mounted) toastError(context, e);
      return;
    } finally {
      if (mounted) setState(() => _checking = false);
    }
    if (!mounted) return;
    if (_many && people == 0) return toast(context, 'No customers match this offer', error: true);
    final short = walletProblem(amount: _amount.text, reason: _reason.text, debit: _debit, balance: balance);
    if (short != null) return toast(context, short, error: true);
    await _ask(api, balance, people);
  }

  Future<void> _ask(Api api, double balance, int people) async {
    final amount = toNum(_amount.text);
    final reason = _reason.text.trim();
    final after = fromPaise(toPaise(balance) + (_debit ? -1 : 1) * toPaise(amount));
    final warnAgain = _unsure;
    var unknown = false;
    var sending = false;
    final done = await showFormSheet(
      context,
      title: _debit ? 'Take back ${rupees(amount)}?' : (_many ? 'Give ${rupees(amount)} to each customer?' : 'Give ${rupees(amount)}?'),
      action: _debit ? 'Take back ${rupees(amount)}' : 'Yes, give ${rupees(amount)}${_many ? ' each' : ''}',
      danger: _debit,
      // Once the answer is unknown this sheet can't send again; the owner has to look at the history first
      problem: () => unknown ? _unsureText : null,
      fields: (c, set) => [
        if (warnAgain) const Banner2('Your last try may already have gone through. Only go on if it is not in the history.', tone: Tone.red, icon: Icons.warning_amber_rounded),
        AppCard(
          color: AppColors.bg,
          child: Column(children: [
            if (_many) ...[
              KeyValue('Who', _targetText()),
              KeyValue('Customers', 'Up to ${count(people)}'),
              KeyValue('Each gets', rupees(amount)),
              KeyValue('Reason', reason),
              const Divider(),
              KeyValue('Total', 'Up to ${rupees(fromPaise(toPaise(amount) * people))}', bold: true),
            ] else ...[
              KeyValue('Customer', _customerName),
              KeyValue('Phone', formatPhone(_customer!['phone'])),
              KeyValue('Reason', reason),
              KeyValue('Balance now', rupees(balance)),
              KeyValue(_debit ? 'Take back' : 'Credit', '${_debit ? '−' : '+'}${rupees(amount)}', color: _debit ? AppColors.red : AppColors.green),
              const Divider(),
              KeyValue('New balance', rupees(after), bold: true),
            ],
          ]),
        ),
      ],
      onSave: () async {
        // Two taps before the button greys out: the second one is dropped, not sent
        if (sending) return Completer<String?>().future;
        sending = true;
        try {
          if (_many) {
            final res = await api.post('/admin/wallet/credit-bulk', {
              'amount': amount,
              'reason': reason,
              'target': _target,
              if (_target == 'new_users') 'daysJoined': _daysJoined,
              if (_target == 'by_date') ...{'fromDate': _from, 'toDate': _to},
            });
            return '${rupees(amount)} given to ${plural(toInt(res.map['creditedCount']), 'customer')}';
          }
          await api.post('/admin/wallet/${_debit ? 'debit' : 'credit'}-user', {'userId': _customer!['id'], 'amount': amount, 'reason': reason});
          return _debit ? '${rupees(amount)} taken back from $_customerName' : '${rupees(amount)} given to $_customerName';
        } catch (e) {
          final error = ApiException.from(e);
          if (!outcomeUnknown(error)) rethrow;
          unknown = true;
          throw ApiException(_unsureText);
        } finally {
          sending = false;
        }
      },
    );
    if (!mounted) return;
    if (done || unknown) {
      ref.invalidate(creditHistoryProvider);
      ref.invalidate(_balanceProvider);
    }
    setState(() {
      _unsure = !done && (unknown || warnAgain);
      if (done) {
        _amount.clear();
        _reason.clear();
        _customer = null;
      }
    });
  }

  String _targetText() => switch (_target) {
        'new_users' => 'Joined in the last ${plural(_daysJoined, 'day')}',
        'by_date' => 'Joined ${formatDate(_from)} to ${formatDate(_to)}',
        _ => 'All customers',
      };

  @override
  Widget build(BuildContext context) {
    final amount = toPaise(_amount.text) > 0 ? '${rupees(_amount.text)} ' : '';
    return Scaffold(
      appBar: AppBar(title: const Text('Wallet credits')),
      body: RefreshIndicator(
        color: AppColors.accent,
        onRefresh: () async {
          ref.invalidate(_balanceProvider);
          try {
            ref.invalidate(creditHistoryProvider);
            await ref.read(creditHistoryProvider.future);
          } catch (_) {/* shown in the history card */}
        },
        child: PageList(children: [
          Segmented(
            value: _mode,
            options: const {_Mode.credit: 'One customer', _Mode.many: 'Many', _Mode.debit: 'Take back'},
            onChanged: (m) => setState(() => _mode = m),
          ),
          SectionCard(
            icon: switch (_mode) { _Mode.credit => Icons.add_card_rounded, _Mode.many => Icons.celebration_outlined, _Mode.debit => Icons.undo_rounded },
            title: switch (_mode) { _Mode.credit => 'Credit a customer', _Mode.many => 'Offer to many customers', _Mode.debit => 'Take money back' },
            subtitle: switch (_mode) {
              _Mode.credit => 'Adds money to one wallet',
              _Mode.many => 'A festival bonus or welcome gift',
              _Mode.debit => 'To undo a credit given by mistake',
            },
            children: [
              if (_many) ..._audience() else _customerBox(),
              const SizedBox(height: 14),
              AppField(label: _many ? 'Amount for each customer' : 'Amount', prefix: currencyPrefix, hint: '100', controller: _amount, kind: FieldKind.number, onChanged: (_) => setState(() {})),
              const SizedBox(height: 4),
              Suggestions([for (final a in const [50, 100, 200, 500]) rupees(a)], onPick: (w) => setState(() => _amount.text = w.replaceAll(RegExp(r'\D'), ''))),
              const SizedBox(height: 10),
              AppField(label: _many ? 'Offer name' : 'Reason', hint: _debit ? 'Credited twice by mistake' : 'Diwali bonus', controller: _reason, maxLength: 200),
              const SizedBox(height: 4),
              Suggestions(
                _debit ? const ['Given by mistake', 'Wrong amount'] : (_many ? const ['Festival bonus', 'Welcome gift'] : const ['Refund', 'Welcome gift', 'Sorry for the delay']),
                onPick: (w) => setState(() => _reason.text = w),
              ),
              if (_unsure) Padding(padding: const EdgeInsets.only(top: 12), child: Banner2(_unsureText, tone: Tone.red, icon: Icons.warning_amber_rounded, action: 'I checked the history', onAction: () => setState(() => _unsure = false))),
              const SizedBox(height: 14),
              BusyButton(
                label: (_debit ? 'Take back $amount' : 'Give $amount${_many ? 'to each' : ''}').trim(),
                icon: _debit ? Icons.undo_rounded : Icons.add_rounded,
                danger: _debit,
                busy: _checking,
                onPressed: _submit,
              ),
            ],
          ),
          const SectionTitle('History'),
          const CreditHistoryCard(),
        ]),
      ),
    );
  }

  List<Widget> _audience() => [
        ChipRow(
          value: _target,
          options: const {'all': 'All customers', 'new_users': 'New customers', 'by_date': 'By joining date'},
          onChanged: (t) => setState(() => _target = t),
        ),
        if (_target == 'new_users') ...[
          const SizedBox(height: 12),
          AppField(label: 'Joined within the last (days)', controller: _days, kind: FieldKind.integer, maxLength: 4),
        ],
        if (_target == 'by_date') ...[
          const SizedBox(height: 12),
          FieldRow([
            DateField(label: 'Joined from', value: _from, max: istToday(), hint: 'Date', onChanged: (v) => setState(() => _from = v)),
            DateField(label: 'Joined to', value: _to, max: istToday(), hint: 'Date', onChanged: (v) => setState(() => _to = v)),
          ]),
        ],
      ];

  Widget _customerBox() {
    Future<void> pick() async {
      final u = await pickCustomer(context);
      if (u != null && mounted) setState(() => _customer = u);
    }

    final c = _customer;
    if (c == null) {
      return OutlinedButton.icon(onPressed: pick, icon: const Icon(Icons.person_search_rounded), label: const Text('Choose a customer'));
    }
    final balance = ref.watch(_balanceProvider(str(c['id'])));
    return AppCard(
      color: AppColors.blueTint,
      borderColor: const Color(0xFFCBDBFA),
      padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
      onTap: pick,
      child: Row(children: [
        Avatar(_customerName),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_customerName, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            Text(formatPhone(c['phone']), style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            Text(
              balance.when(data: (b) => 'Wallet balance: ${rupees(b)}', loading: () => 'Wallet balance: …', error: (_, _) => "Couldn't load the balance"),
              style: context.text.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: AppColors.blue),
            ),
          ]),
        ),
        TextButton(onPressed: pick, child: const Text('Change')),
      ]),
    );
  }
}
