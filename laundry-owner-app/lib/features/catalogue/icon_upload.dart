import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/api/api.dart';
import '../../core/utils/format.dart';

const iconSizeHelp = 'Best size: square, 512 × 512 pixels (at least 128 × 128). PNG with a clear background looks best; JPG and WebP also work. '
    'A picture that is not square is kept whole, with empty space at its sides.';

/// The picture as an icon: a 512 × 512 PNG with the whole picture in the middle. Throws an [ApiException] to show.
Future<Uint8List> squareIcon(Uint8List bytes) async {
  const size = 512.0;
  final ui.Image image;
  try {
    image = (await (await ui.instantiateImageCodec(bytes)).getNextFrame()).image;
  } catch (_) {
    throw ApiException('This picture could not be opened. Try another one.');
  }
  final w = image.width.toDouble(), h = image.height.toDouble();
  if (max(w, h) < 128) throw ApiException('This picture is too small and would look blurred. Use at least 128 × 128 pixels.');
  final k = size / max(w, h);
  final recorder = ui.PictureRecorder();
  ui.Canvas(recorder).drawImageRect(image, ui.Rect.fromLTWH(0, 0, w, h), ui.Rect.fromLTWH((size - w * k) / 2, (size - h * k) / 2, w * k, h * k),
      ui.Paint()..filterQuality = ui.FilterQuality.medium);
  final out = await recorder.endRecording().toImage(512, 512);
  final png = await out.toByteData(format: ui.ImageByteFormat.png);
  image.dispose();
  out.dispose();
  return png!.buffer.asUint8List();
}

/// Picks a photo, saves it as an icon of this business and gives its address; null when nothing was picked.
Future<String?> uploadIcon(WidgetRef ref, {void Function()? picked}) async {
  final api = ref.read(apiProvider);
  final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1024, maxHeight: 1024);
  if (file == null) return null;
  picked?.call();
  final image = 'data:image/png;base64,${base64Encode(await squareIcon(await file.readAsBytes()))}';
  return (await api.post('/admin/icons', {'image': image, 'name': file.name})).map['image'] as String?;
}

/// { own, shared }: uploaded icons to choose from. None from a server without icon upload.
final iconPicturesProvider = FutureProvider.autoDispose<({bool upload, List<Map<String, dynamic>> own, List<Map<String, dynamic>> shared})>((ref) async {
  try {
    final m = (await ref.watch(apiProvider).get('/admin/icons')).map;
    return (upload: true, own: asList(m['own']), shared: asList(m['shared']));
  } on ApiException catch (e) {
    return (upload: e.status != 404, own: const <Map<String, dynamic>>[], shared: const <Map<String, dynamic>>[]);
  }
}, retry: (_, _) => null);
