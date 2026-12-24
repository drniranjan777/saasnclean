import 'dart:convert';

import '../../core/utils/format.dart';

/// Invoice settings are nested maps, addressed by paths like "tag.brand" (the rules of the dashboard's InvoiceSettingsPage).

/// What a branch manager may change for their own store (the server enforces it)
const managerKeys = {'phone', 'email', 'address', 'header', 'footer', 'terms', 'instructions', 'thankYou', 'paperSize', 'copies', 'tag.labelSize', 'tag.offsetXmm', 'tag.offsetYmm'};

Object? getPath(Map<String, dynamic> m, String path) {
  Object? at = m;
  for (final k in path.split('.')) {
    if (at is! Map) return null;
    at = at[k];
  }
  return at;
}

/// A copy with one value changed
Map<String, dynamic> setPath(Map<String, dynamic> m, String path, Object? value) {
  final dot = path.indexOf('.');
  if (dot < 0) return {...m, path: value};
  final key = path.substring(0, dot);
  return {...m, key: setPath(asMap(m[key]), path.substring(dot + 1), value)};
}

Map<String, dynamic> mergeSettings(Map<String, dynamic> base, Map<String, dynamic> over) => {
      ...base,
      for (final e in over.entries) e.key: e.value is Map && base[e.key] is Map ? mergeSettings(asMap(base[e.key]), asMap(e.value)) : e.value,
    };

/// Only what differs from [base]: a store keeps its own changes and follows the global settings in everything else
Map<String, dynamic> diffSettings(Map<String, dynamic> value, Map<String, dynamic> base) {
  final out = <String, dynamic>{};
  for (final e in value.entries) {
    if (e.value is Map) {
      final d = diffSettings(asMap(e.value), asMap(base[e.key]));
      if (d.isNotEmpty) out[e.key] = d;
    } else if (jsonEncode(e.value) != jsonEncode(base[e.key])) {
      out[e.key] = e.value;
    }
  }
  return out;
}

/// The server silently drops a tag brand or format it can't use, so say it here
String? settingsProblem(Map<String, dynamic> form) {
  final format = str(getPath(form, 'tag.format'));
  if (!format.contains('{ORDER}') || !format.contains('{SEQ}')) return 'The tag number format must include {ORDER} and {SEQ}';
  if (str(getPath(form, 'tag.brand')).replaceAll(RegExp('[^A-Za-z0-9]'), '').isEmpty) return 'Enter a brand code for the tags (letters and digits)';
  return null;
}

/// The data URL the upload endpoint takes, or null when the bytes aren't PNG, JPEG or WebP
String? imageDataUrl(List<int> b) {
  bool at(int i, String s) => b.length >= i + s.length && String.fromCharCodes(b.sublist(i, i + s.length)) == s;
  final type = at(1, 'PNG')
      ? 'png'
      : b.length > 2 && b[0] == 0xFF && b[1] == 0xD8
          ? 'jpeg'
          : at(0, 'RIFF') && at(8, 'WEBP')
              ? 'webp'
              : null;
  return type == null ? null : 'data:image/$type;base64,${base64Encode(b)}';
}
