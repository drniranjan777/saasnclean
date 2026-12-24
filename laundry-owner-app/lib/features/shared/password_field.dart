import 'package:flutter/material.dart';

import '../../core/widgets/forms.dart';

/// A new password for someone else's login: hidden, with a button to show it.
class PasswordField extends StatefulWidget {
  const PasswordField({super.key, required this.label, required this.onChanged, this.helper});
  final String label;
  final String? helper;
  final ValueChanged<String> onChanged;

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _show = false;

  @override
  Widget build(BuildContext context) => Labeled(
        widget.label,
        TextFormField(
          obscureText: !_show,
          autocorrect: false,
          enableSuggestions: false,
          onChanged: widget.onChanged,
          decoration: InputDecoration(
            helperText: widget.helper,
            suffixIcon: IconButton(
              tooltip: _show ? 'Hide password' : 'Show password',
              icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
              onPressed: () => setState(() => _show = !_show),
            ),
          ),
        ),
      );
}
