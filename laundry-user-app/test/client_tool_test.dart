import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import '../tool/client.dart';

void main() {
  test('every client in clients/ is complete', () {
    final codes = [for (final d in Directory('clients').listSync().whereType<Directory>()) if (File('${d.path}/client.json').existsSync()) d.uri.pathSegments.lastWhere((s) => s.isNotEmpty)];
    expect(codes, isNotEmpty);
    for (final c in codes) {
      Client.read(c); // throws a Problem when something is wrong or two clients clash
      for (final f in ['logo_full', 'logo_wordmark', 'logo_mark', 'app_icon']) {
        expect(File('clients/$c/$f.png').existsSync(), isTrue, reason: '$c: $f');
      }
    }
  });

  test('any two brand colours give readable buttons and text', () {
    for (final p in ['#0B44A8', '#FFD500', '#FFFFFF', '#000000', '#7CFC00', '#E91E63']) {
      for (final a in ['#FF6000', '#FFFF00', '#00E5FF', '#222222']) {
        final c = palette({'primary': p, 'accent': a}, 'test');
        expect(contrast(c['primary']!, 0xFFFFFFFF), greaterThanOrEqualTo(4.5), reason: '$p $a');
        expect(contrast(c['blue']!, 0xFFFFFFFF), greaterThanOrEqualTo(4.5), reason: '$p $a');
        expect(contrast(c['accentDeep']!, 0xFFFFFFFF), greaterThanOrEqualTo(4), reason: '$p $a');
        expect(contrast(c['accentText']!, c['accentTint']!), greaterThanOrEqualTo(4.5), reason: '$p $a');
      }
    }
  });

  test('mistakes are refused', () {
    expect(() => palette({'primary': '#0B44A8'}, 'x'), throwsA(isA<Problem>()));
    expect(() => palette({'primary': 'blue', 'accent': '#FF6000'}, 'x'), throwsA(isA<Problem>()));
    expect(() => palette({'primary': '#0B44A8', 'accent': '#FF6000', 'pink': '#FF00FF'}, 'x'), throwsA(isA<Problem>()));
    expect(() => Client.read('nosuchclient'), throwsA(isA<Problem>()));
    expect(() => Client.read('nclean', api: 'https://x.example.com'), throwsA(isA<Problem>()));
  });
}
