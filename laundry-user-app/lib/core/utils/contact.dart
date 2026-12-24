import 'package:url_launcher/url_launcher.dart';

import 'format.dart';

/// Opens the phone dialer, email app, WhatsApp or a web page. Returns false when nothing can handle it.
class Contact {
  Contact._();

  static Future<bool> call(String phone) => _open(Uri(scheme: 'tel', path: phone.replaceAll(RegExp(r'[^0-9+]'), '')));

  static Future<bool> email(String address, {String? subject}) =>
      _open(Uri(scheme: 'mailto', path: address, query: subject == null ? null : 'subject=${Uri.encodeComponent(subject)}'));

  /// WhatsApp chat (adds the store's country code, 91 in India, when it is missing).
  static Future<bool> whatsApp(String phone, {String? message}) {
    var digits = phone.replaceAll(RegExp(r'[^0-9]'), '');
    if (storePhone.indian) {
      if (digits.length == 10) digits = '91$digits';
    } else {
      final national = storePhone.national(phone);
      if (national.length == storePhone.digits) digits = '${storePhone.dial}$national';
    }
    return _open(Uri.https('wa.me', '/$digits', message == null ? null : {'text': message}));
  }

  static Future<bool> web(String url) => _open(Uri.parse(url));

  static Future<bool> _open(Uri uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }
}
