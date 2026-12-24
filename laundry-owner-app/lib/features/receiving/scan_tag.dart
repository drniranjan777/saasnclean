import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/theme/app_theme.dart';

/// Camera page that returns the first code it reads (a garment tag or the order's barcode), or null.
Future<String?> scanTag(BuildContext context) =>
    Navigator.of(context, rootNavigator: true).push<String>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => const _ScanPage()));

class _ScanPage extends StatefulWidget {
  const _ScanPage();

  @override
  State<_ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<_ScanPage> {
  bool _done = false; // the camera reports the same code many times

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        appBar: AppBar(title: const Text('Scan a tag')),
        body: Stack(alignment: Alignment.center, children: [
          MobileScanner(
            onDetect: (capture) {
              final code = capture.barcodes.map((b) => b.rawValue?.trim() ?? '').where((c) => c.isNotEmpty).firstOrNull;
              if (_done || code == null) return;
              _done = true;
              Navigator.pop(context, code);
            },
            errorBuilder: (_, _) => const Padding(
              padding: EdgeInsets.all(32),
              child: Center(
                child: Text("The camera can't be used. Allow it in your phone's settings, or type the tag number instead.",
                    textAlign: TextAlign.center, style: TextStyle(color: Colors.white, height: 1.5)),
              ),
            ),
          ),
          IgnorePointer(
            child: Container(
              width: 270,
              height: 170,
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.accent, width: 3)),
            ),
          ),
        ]),
      );
}
