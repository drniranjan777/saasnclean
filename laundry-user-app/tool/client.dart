// Builds the customer app for one client. Each has a folder in clients/ with client.json, its logos and its icon.
//
//   dart run tool/client.dart list
//   dart run tool/client.dart new <code>
//   dart run tool/client.dart use <code> [--api <address>]
//   dart run tool/client.dart build <code> <apk|appbundle|ipa> [--api <address>]
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:image/image.dart' as img;

const _logos = ['logo_full.png', 'logo_wordmark.png', 'logo_mark.png'];

/// A mistake in the client's folder or the command, told without a stack trace
class Problem implements Exception {
  Problem(this.message);
  final String message;
}

Never _fail(String message) => throw Problem(message);

Future<void> main(List<String> args) async {
  if (!File('pubspec.yaml').existsSync() || !Directory('clients').existsSync()) {
    stderr.writeln('Run this from the laundry-user-app folder.');
    exitCode = 1;
    return;
  }
  try {
    String? api;
    final rest = <String>[];
    for (var i = 0; i < args.length; i++) {
      if (args[i] == '--api') {
        api = ++i < args.length ? args[i] : _fail('--api needs an address');
      } else {
        rest.add(args[i]);
      }
    }
    switch (rest) {
      case ['list']:
        for (final c in _codes()) {
          final m = _json(c);
          stdout.writeln('${c.padRight(20)} ${m['name']}  ${m['androidId']}  ${'${m['apiUrl']}'.isEmpty ? '(no server yet)' : m['apiUrl']}');
        }
      case ['new', final code]:
        _new(code);
      case ['use', final code]:
        await use(Client.read(code, api: api));
      case ['build', final code, final kind && ('apk' || 'appbundle' || 'ipa')]:
        await _build(Client.read(code, api: api, release: true), kind);
      default:
        _fail('Use: list | new <code> | use <code> [--api <address>] | build <code> <apk|appbundle|ipa> [--api <address>]');
    }
  } on Problem catch (e) {
    stderr.writeln(e.message);
    exitCode = 1;
  }
}

List<String> _codes() => [
      for (final d in Directory('clients').listSync().whereType<Directory>())
        if (File('${d.path}/client.json').existsSync()) d.uri.pathSegments.lastWhere((s) => s.isNotEmpty),
    ]..sort();

Map<String, dynamic> _json(String code) {
  final f = File('clients/$code/client.json');
  if (!f.existsSync()) _fail('There is no client "$code". Known: ${_codes().join(', ')}');
  try {
    return jsonDecode(f.readAsStringSync()) as Map<String, dynamic>;
  } catch (e) {
    _fail('clients/$code/client.json can\'t be read: $e');
  }
}

class Client {
  Client._(this.code, this.name, this.apiUrl, this.androidId, this.iosId, this.version, this.build, this.signing, this.colors);
  final String code, name, apiUrl, androidId, iosId, version;
  final int build;
  final String signing; // key.properties for Google Play, from the app's folder
  final Map<String, int> colors;

  String get dir => 'clients/$code';

  /// Reads and checks a client. [release]: for a build that leaves this PC, so a server is needed.
  static Client read(String code, {String? api, bool release = false}) {
    if (!RegExp(r'^[a-z][a-z0-9]{2,19}$').hasMatch(code)) _fail('A client\'s code is 3 to 20 small letters and digits, e.g. nclean');
    final m = _json(code);
    final where = 'clients/$code/client.json';
    String text(String k) => m[k] is String ? (m[k] as String).trim() : _fail('$where: "$k" is missing');

    final name = text('name');
    if (name.isEmpty || name.length > 30 || RegExp(r'''[<>&"'\\$@/\r\n]''').hasMatch(name)) _fail('$where: "name" must be 1 to 30 characters, without < > & " \' \\ \$ @ /');
    final id = RegExp(r'^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$');
    if (!id.hasMatch(text('androidId'))) _fail('$where: "androidId" must look like com.company.customer');
    if (!RegExp(r'^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$').hasMatch(text('iosId'))) _fail('$where: "iosId" must look like com.company.customer');
    if (!RegExp(r'^\d+\.\d+\.\d+$').hasMatch(text('version'))) _fail('$where: "version" must look like 1.0.0');
    final build = m['build'];
    if (build is! int || build < 1) _fail('$where: "build" must be a number from 1; raise it for every upload to a store');

    // Two clients with one id would replace each other's app on customers' phones; one server would mix their data
    final server = text('apiUrl');
    for (final other in _codes().where((c) => c != code)) {
      final o = _json(other);
      if (o['androidId'] == m['androidId'] || o['iosId'] == m['iosId']) _fail('$where: the app id is already used by "$other"');
      if (server.isNotEmpty && o['apiUrl'] == server) _fail('$where: the server is already used by "$other"');
    }
    final url = api ?? server;
    if (url.isEmpty && release) _fail('$where: "apiUrl" is empty. Put in this client\'s server (https://…/api/v1), or give a test server with --api.');
    if (url.isNotEmpty) {
      final u = Uri.tryParse(url);
      if (u == null || u.host.isEmpty || !url.endsWith('/api/v1')) _fail('The server address must end in /api/v1: $url');
      if (api == null && u.scheme != 'https') _fail('$where: "apiUrl" must start with https://');
    }
    return Client._(code, name, url, text('androidId'), text('iosId'), text('version'), build, m['signing'] is String ? m['signing'] as String : 'clients/$code/key.properties',
        palette(m['colors'] is Map ? Map<String, dynamic>.from(m['colors'] as Map) : const {}, where));
  }
}

// ---- Colours ----

int _mix(int c, int with_, double part) {
  int ch(int shift) => (((c >> shift) & 0xFF) * (1 - part) + ((with_ >> shift) & 0xFF) * part).round();
  return 0xFF000000 | (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

double _light(int c) {
  double ch(int shift) {
    final v = ((c >> shift) & 0xFF) / 255;
    return v <= 0.03928 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble();
  }

  return 0.2126 * ch(16) + 0.7152 * ch(8) + 0.0722 * ch(0);
}

double contrast(int a, int b) {
  final x = _light(a), y = _light(b);
  return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
}

/// [c], darkened as little as needed to read well against [on]
int _readable(int c, int on, double ratio) {
  var out = c;
  for (var part = 0.02; contrast(out, on) < ratio && part < 1; part += 0.02) {
    out = _mix(c, 0xFF000000, part);
  }
  return out;
}

const _white = 0xFFFFFFFF, _black = 0xFF000000;

/// Every colour of the app from the two brand colours; any of them can be set by name instead.
Map<String, int> palette(Map<String, dynamic> given, String where) {
  final set = <String, int>{};
  given.forEach((k, v) {
    final m = RegExp(r'^#([0-9A-Fa-f]{6})$').firstMatch('$v');
    if (m == null) _fail('$where: colour "$k" must look like #0B44A8');
    set[k] = 0xFF000000 | int.parse(m.group(1)!, radix: 16);
  });
  if (!set.containsKey('primary') || !set.containsKey('accent')) _fail('$where: "colors" needs "primary" and "accent"');
  final p = _readable(set['primary']!, _white, 4.5); // white text stands on it
  final a = set['accent']!;
  final tint = set['accentTint'] ?? _mix(a, _white, 0.9);
  final all = <String, int>{
    'primary': p,
    'primaryDark': _mix(p, _black, 0.22),
    'secondary': _mix(p, _black, 0.58),
    'headerTop': _mix(p, _black, 0.42),
    'blue': _readable(_mix(p, _white, 0.12), _white, 4.5),
    'sky': _mix(p, _white, 0.4),
    'skyDeep': p,
    'primaryTint': _mix(p, _white, 0.91),
    'skyTint': _mix(p, _white, 0.88),
    'accent': a,
    'accentTint': tint,
    'accentDeep': _readable(a, _white, 4.0),
    'accentText': _readable(a, tint, 4.5),
    'accentFrom': _readable(a, _white, 3.3),
    'accentTo': _readable(a, _white, 4.5),
  };
  final unknown = set.keys.where((k) => !all.containsKey(k));
  if (unknown.isNotEmpty) _fail('$where: unknown colour ${unknown.join(', ')}. Known: ${all.keys.join(', ')}');
  all.addAll({...set}..remove('primary'));
  for (final k in ['primary', 'blue', 'accentDeep']) {
    if (contrast(all[k]!, _white) < 3) _fail('$where: colour "$k" is too light for white text on it');
  }
  return all;
}

// ---- Putting a client in place ----

img.Image _png(String path, {int minSide = 1, bool square = false}) {
  final f = File(path);
  if (!f.existsSync()) _fail('$path is missing');
  final i = img.decodePng(f.readAsBytesSync());
  if (i == null) _fail('$path is not a PNG image');
  if (math.max(i.width, i.height) < minSide) _fail('$path is too small (${i.width}×${i.height}); it needs at least $minSide pixels');
  if (square && i.width != i.height) _fail('$path must be square (it is ${i.width}×${i.height})');
  return i.numChannels == 4 && !i.hasPalette ? i : i.convert(numChannels: 4);
}

/// [mark] in the middle of a clear square, filling [part] of it
img.Image _centred(img.Image mark, int side, double part) {
  final scale = side * part / math.max(mark.width, mark.height);
  final small = img.copyResize(mark, width: (mark.width * scale).round(), height: (mark.height * scale).round(), interpolation: img.Interpolation.average);
  return img.compositeImage(img.Image(width: side, height: side, numChannels: 4), small, center: true);
}

Future<void> use(Client c) async {
  // Everything is checked before anything is replaced
  for (final l in _logos) {
    _png('${c.dir}/$l', minSide: 400);
  }
  _png('${c.dir}/app_icon.png', minSide: 1024, square: true);
  final mark = _png('${c.dir}/logo_mark.png');
  final ownFront = File('${c.dir}/app_icon_foreground.png');
  if (ownFront.existsSync()) _png(ownFront.path, minSide: 432, square: true);
  if (c.signing != 'clients/${c.code}/key.properties' && !File(c.signing).existsSync()) _fail('${c.dir}/client.json: signing file ${c.signing} is missing');

  // Half a client must never be built: the mark of the one in use goes first and comes back last
  final state = Directory('.client')..createSync();
  for (final f in ['android.properties', 'defines.json']) {
    final old = File('${state.path}/$f');
    if (old.existsSync()) old.deleteSync();
  }

  // Pictures: the shared ones, then the client's own over them
  final images = Directory('assets/images');
  for (final from in ['clients/_shared/images', '${c.dir}/images']) {
    final d = Directory(from);
    if (!d.existsSync()) continue;
    for (final f in d.listSync().whereType<File>()) {
      f.copySync('${images.path}/${f.uri.pathSegments.last}');
    }
  }
  for (final l in _logos) {
    File('${c.dir}/$l').copySync('${images.path}/$l');
  }
  File('${c.dir}/app_icon.png').copySync('assets/icon/app_icon.png');
  if (ownFront.existsSync()) {
    ownFront.copySync('assets/icon/app_icon_foreground.png');
  } else {
    File('assets/icon/app_icon_foreground.png').writeAsBytesSync(img.encodePng(_centred(mark, 1024, 0.56))); // inside Android's safe circle
  }

  // Launch screens: the mark on white
  const android = {'mdpi': 112, 'hdpi': 168, 'xhdpi': 224, 'xxhdpi': 336, 'xxxhdpi': 448};
  android.forEach((d, side) => File('android/app/src/main/res/drawable-$d/launch_logo.png').writeAsBytesSync(img.encodePng(_centred(mark, side, 1))));
  const ios = {'LaunchImage.png': 120, 'LaunchImage@2x.png': 240, 'LaunchImage@3x.png': 360};
  ios.forEach((f, side) => File('ios/Runner/Assets.xcassets/LaunchImage.imageset/$f').writeAsBytesSync(img.encodePng(_centred(mark, side, 1))));

  await _run('dart', ['run', 'flutter_launcher_icons'], quiet: true);

  File('ios/Flutter/Client.xcconfig').writeAsStringSync('// Written by tool/client.dart\nCLIENT_BUNDLE_ID=${c.iosId}\nCLIENT_APP_NAME=${c.name}\n');
  File('.client/defines.json').writeAsStringSync(const JsonEncoder.withIndent('  ').convert({
    'CLIENT': c.code,
    'APP_NAME': c.name,
    'APP_VERSION': c.version,
    if (c.apiUrl.isNotEmpty) 'API_BASE_URL': c.apiUrl,
    for (final e in c.colors.entries) 'C_${e.key}': e.value,
  }));
  File('.client/android.properties').writeAsStringSync('client=${c.code}\napplicationId=${c.androidId}\nappName=${_escape(c.name)}\nsigning=${c.signing}\n');
  stdout.writeln('${c.name} (${c.code}) is in place. Server: ${c.apiUrl.isEmpty ? 'the emulator\'s (no server set yet)' : c.apiUrl}');
  stdout.writeln('Run it with: flutter run --dart-define-from-file=.client/defines.json');
}

/// Java .properties files are Latin-1: other letters as \uXXXX
String _escape(String s) => s.codeUnits.map((u) => u > 126 ? '\\u${u.toRadixString(16).padLeft(4, '0')}' : String.fromCharCode(u)).join();

Future<void> _build(Client c, String kind) async {
  final http = c.apiUrl.startsWith('http://');
  if (http) stdout.writeln('Note: phones refuse plain http in release builds; use an https address.');
  if (kind == 'appbundle' && !File(c.signing).existsSync()) _fail('Google Play needs this client\'s own signing key: ${c.signing} is missing (see README).');
  await use(c);
  await _run('flutter', [
    'build', kind, '--release',
    if (kind == 'apk') ...['--target-platform', 'android-arm64,android-arm'],
    '--dart-define-from-file=.client/defines.json', '--build-name', c.version, '--build-number', '${c.build}',
  ]);
  if (kind == 'ipa') return stdout.writeln('Done: build/ios/ipa');
  final made = kind == 'apk' ? 'build/app/outputs/flutter-apk/app-release.apk' : 'build/app/outputs/bundle/release/app-release.aab';
  Directory('dist').createSync();
  final out = 'dist/${c.code}-${c.version}-${c.build}.${kind == 'apk' ? 'apk' : 'aab'}';
  File(made).copySync(out);
  stdout.writeln('Done: $out');
  if (!File(c.signing).existsSync()) stdout.writeln('Signed with the test key (fine for trying it, not for Google Play).');
}

Future<void> _run(String command, List<String> args, {bool quiet = false}) async {
  final p = await Process.start(command, args, runInShell: true, mode: quiet ? ProcessStartMode.normal : ProcessStartMode.inheritStdio);
  final said = StringBuffer();
  if (quiet) {
    await Future.wait([p.stdout.transform(utf8.decoder).forEach(said.write), p.stderr.transform(utf8.decoder).forEach(said.write)]);
  }
  if (await p.exitCode != 0) _fail('$said\n"$command ${args.take(2).join(' ')}" failed; the client is not in place.');
}

void _new(String code) {
  if (!RegExp(r'^[a-z][a-z0-9]{2,19}$').hasMatch(code)) _fail('A client\'s code is 3 to 20 small letters and digits, e.g. nclean');
  final dir = Directory('clients/$code');
  if (dir.existsSync()) _fail('clients/$code exists already');
  dir.createSync();
  File('${dir.path}/client.json').writeAsStringSync('${const JsonEncoder.withIndent('  ').convert({
    'name': 'Company Name',
    'apiUrl': '',
    'androidId': 'com.$code.customer',
    'iosId': 'com.$code.customer',
    'version': '1.0.0',
    'build': 1,
    'colors': {'primary': '#0B44A8', 'accent': '#FF6000'},
  })}\n');
  stdout.writeln('''
Made clients/$code. Now:
  1. Fill in clients/$code/client.json: name, server, app ids and the two brand colours.
  2. Add PNG images there: logo_full, logo_wordmark, logo_mark (clear background), app_icon (1024×1024).
     Optional: app_icon_foreground, and images/ with the client's own art (names as in clients/_shared/images).
  3. dart run tool/client.dart build $code apk''');
}
