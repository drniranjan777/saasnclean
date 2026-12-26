import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';

import '../../core/api/api.dart';
import '../../core/session/session.dart';
import '../../core/session/store_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/utils/roles.dart';
import '../../core/widgets/forms.dart';
import 'order_logic.dart';

const _green = Color(0xFF25D366);

/// WhatsApp's own sign
class WhatsAppIcon extends StatelessWidget {
  const WhatsAppIcon({super.key, this.size = 22, this.color});
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) => Icon(FontAwesomeIcons.whatsapp.data, size: size, color: color);
}

/// Name of the store an order is at, outside a build
String storeNow(WidgetRef ref, Order o) {
  final name = str(asMap(o['location'])['name']);
  return name.isNotEmpty ? name : str((ref.read(storesProvider).value ?? const []).where((l) => l['id'] == o['locationId']).firstOrNull?['name']);
}

/// Our Super Admin sees how often this is used; the message itself goes from the store's own phone. Never in the way.
void countWhatsApp(Api api) => api.post('/admin/whatsapp-opened').then((_) {}, onError: (_) {});

/// After a step: "#0012 → Ready" with a button that opens WhatsApp on this phone, at the customer, with the message for
/// that step written. Nothing is sent until the staff press Send there; no WhatsApp service of ours is used.
///
/// Make it before the step: the card that started it may be gone from its tab afterwards.
class TellCustomer {
  TellCustomer(BuildContext context, WidgetRef ref, this.before)
      : _messenger = ScaffoldMessenger.of(context),
        _api = ref.read(apiProvider),
        _store = storeNow(ref, before),
        _allowed = can(ref.read(roleProvider), Cap.customersView);

  final Order before;
  final ScaffoldMessengerState _messenger;
  final Api _api;
  final String _store;
  final bool _allowed;

  static String _place(Order o) => '${o['status']}${o['pickupStartedAt'] != null}';

  /// Offer it when the order is at another step than [before], as the server has it now. [said]: what to show in place of
  /// the step's name.
  Future<void> ifMoved({String said = ''}) async {
    if (!_allowed) return;
    final Order now;
    try {
      final r = await _api.get('/bookings/${before['id']}');
      if (r.saved) return;
      now = fromDetail(r.map);
    } catch (_) {
      return; // the step itself is saved; WhatsApp is still on the order
    }
    if (_place(now) != _place(before)) offer(now, said: said);
  }

  /// False when there is nobody to tell (no number, or a role that doesn't talk to customers) or nothing to say
  bool offer(Order now, {String said = ''}) {
    if (!_allowed || !_messenger.mounted || !tellsCustomer(now)) return false;
    final link = whatsappLink(now, _store);
    if (link.isEmpty) return false;
    final name = str(now['customerName']).trim().split(RegExp(r'\s+')).first;
    _messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        backgroundColor: AppColors.navy,
        duration: const Duration(seconds: 10),
        showCloseIcon: true,
        closeIconColor: Colors.white,
        content: Builder(
          builder: (c) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              const Icon(Icons.check_circle_rounded, color: Color(0xFF63E0A6), size: 20),
              const SizedBox(width: 10),
              Expanded(child: Text(said.isEmpty ? '#${now['orderNumber']} → ${statusPill(now).label}' : said)),
            ]),
            const SizedBox(height: 10),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: _green, foregroundColor: AppColors.navy, minimumSize: const Size(0, 46)),
              onPressed: () async {
                if (await openLink(c, link)) {
                  countWhatsApp(_api);
                  _messenger.hideCurrentSnackBar();
                }
              },
              icon: const WhatsAppIcon(size: 21),
              label: Text('Tell ${name.isEmpty ? 'the customer' : name} on WhatsApp', maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
          ]),
        ),
      ));
    return true;
  }
}
