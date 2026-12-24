import 'package:flutter/material.dart';

import '../../core/api/api.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../../core/theme/app_theme.dart';
import '../business/business_widgets.dart';

typedef EditorValues = ({String heading, String body, String extra});

/// Full-screen editor for long text: a one-line heading, a small extra field, and the text itself with room to write.
/// Pops true when saved.
class TextEditorPage extends StatefulWidget {
  const TextEditorPage({
    super.key,
    required this.title,
    required this.headingLabel,
    required this.bodyLabel,
    required this.problem,
    required this.onSave,
    this.heading = '',
    this.body = '',
    this.extra = '',
    this.extraLabel,
    this.extraHint,
    this.extraHelper,
    this.extraSuggestions = const [],
    this.cleanExtra,
  });

  final String title;
  final String headingLabel;
  final String bodyLabel;
  final String heading;
  final String body;
  final String extra;
  final String? extraLabel; // null: no extra field
  final String? extraHint;
  final String? extraHelper;
  final List<String> extraSuggestions;
  final String Function(String)? cleanExtra;
  final String? Function(EditorValues v) problem;
  final Future<void> Function(EditorValues v) onSave;

  @override
  State<TextEditorPage> createState() => _TextEditorPageState();
}

class _TextEditorPageState extends State<TextEditorPage> {
  late final _heading = TextEditingController(text: widget.heading);
  late final _body = TextEditingController(text: widget.body);
  late final _extra = TextEditingController(text: widget.extra);
  bool _saving = false;
  String? _error;

  EditorValues get _values {
    final extra = _extra.text.trim();
    return (heading: _heading.text.trim(), body: _body.text.trim(), extra: widget.cleanExtra?.call(extra) ?? extra);
  }

  bool get _dirty => _heading.text != widget.heading || _body.text != widget.body || _extra.text != widget.extra;

  @override
  void dispose() {
    _heading.dispose();
    _body.dispose();
    _extra.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final v = _values;
    final p = widget.problem(v);
    if (p != null) return setState(() => _error = p);
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onSave(v);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (popped, _) async {
          if (popped || _saving) return;
          final leave = !_dirty || await confirm(context, title: 'Leave without saving?', message: 'What you wrote will be lost.', action: 'Leave', danger: true);
          if (leave && context.mounted) Navigator.of(context).pop(false);
        },
        child: Scaffold(
          appBar: AppBar(title: Text(widget.title)),
          bottomNavigationBar: Padding(
            // Stays above the keyboard
            padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
            child: Material(
              color: Colors.white,
              elevation: 8,
              child: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                  child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded)),
                    BusyButton(label: 'Save', busy: _saving, onPressed: _save),
                  ]),
                ),
              ),
            ),
          ),
          body: PageList(gap: 14, children: [
            AppField(label: widget.headingLabel, controller: _heading, maxLines: 2, maxLength: 255),
            if (widget.extraLabel != null) ...[
              AppField(label: widget.extraLabel!, controller: _extra, hint: widget.extraHint, helper: widget.extraHelper, maxLength: 255),
              if (widget.extraSuggestions.isNotEmpty) Suggestions(widget.extraSuggestions, onPick: (w) => _extra.text = w),
            ],
            Labeled(
              widget.bodyLabel,
              TextField(
                controller: _body,
                minLines: 12,
                maxLines: null,
                keyboardType: TextInputType.multiline,
                textCapitalization: TextCapitalization.sentences,
                style: context.text.bodyMedium?.copyWith(height: 1.5),
              ),
            ),
          ]),
        ),
      );
}
