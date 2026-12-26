import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/config/env.dart';
import '../../core/session/company.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';

/// One sign-in for the owner, branch managers and store staff: the server says who it is and what they may open.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  late final _code = TextEditingController(text: savedCompany(ref.read(prefsProvider))?.code ?? '');
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _hidden = true;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _code.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (_busy) return;
    if (Env.usesCompanyCode && _code.text.trim().isEmpty) return setState(() => _error = 'Enter your Company Code');
    if (_email.text.trim().isEmpty || _password.text.isEmpty) return setState(() => _error = 'Enter your email and password');
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final company = Env.usesCompanyCode ? await ref.read(companyDirectoryProvider).find(_code.text) : null;
      await ref.read(sessionProvider.notifier).signIn(_email.text, _password.text, company: company); // the router then opens Home
      TextInput.finishAutofillContext();
    } catch (e) {
      if (mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _forgot() async {
    FocusScope.of(context).unfocus();
    var code = _code.text.trim(), email = _email.text.trim();
    final sent = await showFormSheet(
      context,
      title: 'Forgot password?',
      subtitle: 'We email you a link to choose a new password.',
      action: 'Send the link',
      problem: () => Env.usesCompanyCode && code.trim().isEmpty
          ? 'Enter your Company Code'
          : !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email.trim())
              ? 'Enter the email you sign in with'
              : null,
      fields: (c, set) => [
        if (Env.usesCompanyCode) AppField(label: 'Company Code', hint: 'e.g. NCLEAN', initial: code, maxLength: 20, onChanged: (v) => code = v),
        AppField(label: 'Email', hint: 'you@example.com', initial: email, kind: FieldKind.email, onChanged: (v) => email = v),
      ],
      onSave: () async {
        final company = Env.usesCompanyCode ? await ref.read(companyDirectoryProvider).find(code) : null;
        await ref.read(sessionProvider.notifier).forgotPassword(email, company: company);
        return null;
      },
    );
    if (!sent || !mounted) return;
    if (Env.usesCompanyCode) _code.text = code.trim().toUpperCase();
    _email.text = email.trim();
    await showAppSheet<void>(context, title: 'Check your email', builder: (c, _) => [
      Text('If ${email.trim()} has an account at this store, a link to choose a new password is on its way. It works for 30 minutes.', style: c.text.bodyMedium?.copyWith(height: 1.45)),
      Text('Nothing there? Look in the spam folder, and check the email and the Company Code.', style: c.text.bodySmall?.copyWith(color: AppColors.muted, height: 1.4)),
      FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK')),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final notice = ref.watch(sessionProvider).notice;
    return AnnotatedRegion(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: Colors.white,
        body: SingleChildScrollView(
          child: Column(children: [
            ClipPath(
              clipper: _WaveClipper(),
              child: Container(
                width: double.infinity,
                padding: EdgeInsets.fromLTRB(28, MediaQuery.paddingOf(context).top + 38, 28, 78),
                decoration: const BoxDecoration(gradient: AppColors.heroGradient),
                child: Stack(clipBehavior: Clip.none, children: [
                  const Positioned(right: -10, top: -8, child: _Bubble(76, 0.10)),
                  const Positioned(right: 62, top: 58, child: _Bubble(26, 0.14)),
                  const Positioned(left: -22, bottom: -34, child: _Bubble(64, 0.08)),
                  Center(
                    child: Container(
                      constraints: const BoxConstraints(maxWidth: 330),
                      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(22),
                        boxShadow: const [BoxShadow(color: Color(0x33000B33), blurRadius: 26, offset: Offset(0, 12))],
                      ),
                      child: Image.asset('assets/images/logo_full.png', semanticLabel: Env.appName),
                    ),
                  ),
                ]),
              ),
            ),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Padding(
                padding: EdgeInsets.fromLTRB(24, 6, 24, 28 + MediaQuery.paddingOf(context).bottom), // clear of the phone's own buttons
                child: AutofillGroup(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text('Welcome back', style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                    const SizedBox(height: 4),
                    Text('Sign in to run your store: orders, billing, customers and reports.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted, height: 1.4)),
                    if (notice != null) ...[const SizedBox(height: 16), Banner2(notice)],
                    const SizedBox(height: 22),
                    if (Env.usesCompanyCode) ...[
                      Labeled(
                        'Company Code',
                        TextField(
                          controller: _code,
                          textInputAction: TextInputAction.next,
                          textCapitalization: TextCapitalization.characters,
                          autocorrect: false,
                          enableSuggestions: false,
                          maxLength: 20,
                          decoration: const InputDecoration(hintText: 'e.g. NCLEAN', counterText: '', prefixIcon: Icon(Icons.storefront_outlined)),
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                    Labeled(
                      'Email',
                      TextField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.username, AutofillHints.email],
                        decoration: const InputDecoration(hintText: 'you@example.com', prefixIcon: Icon(Icons.mail_outline_rounded)),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Labeled(
                      'Password',
                      TextField(
                        controller: _password,
                        obscureText: _hidden,
                        textInputAction: TextInputAction.done,
                        autofillHints: const [AutofillHints.password],
                        onSubmitted: (_) => _signIn(),
                        decoration: InputDecoration(
                          hintText: 'Your password',
                          prefixIcon: const Icon(Icons.lock_outline_rounded),
                          suffixIcon: IconButton(
                            tooltip: _hidden ? 'Show password' : 'Hide password',
                            onPressed: () => setState(() => _hidden = !_hidden),
                            icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 21),
                          ),
                        ),
                      ),
                    ),
                    Align(alignment: Alignment.centerRight, child: TextButton(onPressed: _busy ? null : _forgot, child: const Text('Forgot password?'))),
                    if (_error != null) ...[const SizedBox(height: 14), Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded)],
                    const SizedBox(height: 14),
                    SizedBox(height: 54, child: BusyButton(label: 'Sign in', busy: _busy, accent: true, onPressed: _signIn)),
                    const SizedBox(height: 20),
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      const Icon(Icons.verified_user_outlined, size: 16, color: AppColors.faint),
                      const SizedBox(width: 6),
                      Flexible(child: Text('For the owner, managers and store staff', style: context.text.bodySmall?.copyWith(color: AppColors.muted))),
                    ]),
                  ]),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble(this.size, this.alpha);
  final double size;
  final double alpha;

  @override
  Widget build(BuildContext context) =>
      Container(width: size, height: size, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: alpha)));
}

/// The logo's wave as the header's lower edge
class _WaveClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size s) => Path()
    ..lineTo(0, s.height - 34)
    ..cubicTo(s.width * 0.28, s.height + 14, s.width * 0.55, s.height - 62, s.width, s.height - 16)
    ..lineTo(s.width, 0)
    ..close();

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}
