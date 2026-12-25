import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:laundry_owner/core/api/api.dart';
import 'package:laundry_owner/core/theme/app_theme.dart';
import 'package:laundry_owner/features/catalogue/cloth_icons.dart';
import 'package:laundry_owner/features/catalogue/icon_picker.dart';
import 'package:laundry_owner/features/catalogue/icon_upload.dart';

/// Uploaded icons: made square, and chosen beside the library's own
class _Api implements Api {
  _Api(this.icons);
  final Map<String, dynamic>? icons; // null: a server from before icon upload

  @override
  Future<ApiResult> get(String path, {Map<String, dynamic>? query, String? storeId}) async =>
      icons == null ? throw ApiException('Not found', status: 404) : ApiResult(icons, '');

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

Future<Uint8List> _png(int w, int h) async {
  final r = ui.PictureRecorder();
  ui.Canvas(r).drawRect(ui.Rect.fromLTWH(0, 0, w + 0.0, h + 0.0), ui.Paint()..color = const Color(0xFFFF0000));
  return (await (await r.endRecording().toImage(w, h)).toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
}

void main() {
  test('a wide picture becomes a square with clear space above and below', () async {
    final image = (await (await ui.instantiateImageCodec(await squareIcon(await _png(400, 200)))).getNextFrame()).image;
    expect((image.width, image.height), (512, 512));
    final px = (await image.toByteData())!;
    int alpha(int x, int y) => px.getUint8((y * 512 + x) * 4 + 3);
    expect((alpha(256, 60), alpha(256, 256), alpha(4, 256), alpha(256, 450)), (0, 255, 255, 0));
    await expectLater(squareIcon(await _png(60, 40)), throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('too small'))));
    await expectLater(squareIcon(Uint8List.fromList([1, 2, 3])), throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('could not be opened'))));
  });

  Future<List<IconChoice>> open(WidgetTester t, Map<String, dynamic>? icons, {String image = ''}) async {
    final chosen = <IconChoice>[];
    t.view.physicalSize = const Size(360, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(ProviderScope(
      overrides: [apiProvider.overrideWithValue(_Api(icons))],
      child: MaterialApp(
        theme: AppTheme.light(useGoogleFonts: false),
        home: Scaffold(body: IconField(value: 'shirt', image: image, auto: clothIcon('shirt')!, autoLabel: 'Automatic', onChanged: chosen.add)),
      ),
    ));
    await t.tap(find.text('Change'));
    await t.pumpAndSettle();
    return chosen;
  }

  testWidgets('uploaded and shared icons are offered; one of the library takes the place of a picture', (t) async {
    final icons = {
      'own': [{'id': 'a.png', 'image': '/uploads/icons/a.png'}],
      'shared': [{'id': 'b.png', 'name': 'School uniform', 'image': '/uploads/shared-icons/b.png'}],
    };
    final chosen = await open(t, icons, image: '/uploads/icons/a.png');
    expect(find.text('Your own picture'), findsOneWidget);
    expect(find.text('Upload your icon'), findsOneWidget);
    expect(find.textContaining('512 × 512'), findsOneWidget);
    expect(find.text('Your icons'), findsOneWidget);
    await t.tap(find.text('School uniform'));
    await t.pumpAndSettle();
    expect(chosen.last, (icon: 'shirt', image: '/uploads/shared-icons/b.png'));
    await t.tap(find.text('Change'));
    await t.pumpAndSettle();
    await t.tap(find.text('Saree'));
    await t.pumpAndSettle();
    expect(chosen.last, (icon: 'saree', image: ''));
    expect(t.takeException(), isNull);
  });

  testWidgets('a server without icon upload: the library as before', (t) async {
    await open(t, null);
    expect(find.text('Upload your icon'), findsNothing);
    expect(find.text('Saree'), findsOneWidget);
  });
}
