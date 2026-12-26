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
import 'login_header.dart';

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
  void initState() {
    super.initState();
    _code; // read now: too late once the page closes
  }

  @override
  void dispose() {
    _code.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (_busy) return;
    if (Env.usesCompanyCode && _code.text.trim().isEmpty) return setState(() => _error = 'Enter your store code');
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
      if (mounted) setState(() => _error = _said(e).message);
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
          ? 'Enter your store code'
          : !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email.trim())
              ? 'Enter the email you sign in with'
              : null,
      fields: (c, set) => [
        if (Env.usesCompanyCode) AppField(label: 'Store Code', hint: 'Enter your store code', initial: code, maxLength: 20, onChanged: (v) => code = v),
        AppField(label: 'Email', hint: 'you@example.com', initial: email, kind: FieldKind.email, onChanged: (v) => email = v),
      ],
      onSave: () async {
        final company = Env.usesCompanyCode ? await ref.read(companyDirectoryProvider).find(code).catchError((Object e) => throw _said(e)) : null;
        await ref.read(sessionProvider.notifier).forgotPassword(email, company: company);
        return null;
      },
    );
    if (!sent || !mounted) return;
    if (Env.usesCompanyCode) _code.text = code.trim().toUpperCase();
    _email.text = email.trim();
    await showAppSheet<void>(context, title: 'Check your email', builder: (c, _) => [
      Text('If ${email.trim()} has an account at this store, a link to choose a new password is on its way. It works for 30 minutes.', style: c.text.bodyMedium?.copyWith(height: 1.45)),
      Text('Nothing there? Look in the spam folder, and check the email and the Store Code.', style: c.text.bodySmall?.copyWith(color: AppColors.muted, height: 1.4)),
      FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK')),
    ]);
  }

  static final _link = TextButton.styleFrom(foregroundColor: AppColors.accentDeep, padding: const EdgeInsets.symmetric(horizontal: 6));

  /// The directory's own words say "Company Code", which is called Store Code on this page
  ApiException _said(Object e) {
    final problem = ApiException.from(e);
    return problem.message.contains('Company Code') ? ApiException(problem.message.replaceAll('Company Code', 'Store Code'), status: problem.status) : problem;
  }

  Widget _field(String label, Widget child) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(label, style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy)),
        const SizedBox(height: 7),
        child,
      ]);

  @override
  Widget build(BuildContext context) {
    final notice = ref.watch(sessionProvider).notice;
    return AnnotatedRegion(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: Colors.white,
        body: SingleChildScrollView(
          child: Column(children: [
            const LoginHeader(),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Padding(
                padding: EdgeInsets.fromLTRB(24, 10, 24, 20 + MediaQuery.paddingOf(context).bottom), // clear of the phone's own buttons
                child: AutofillGroup(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text('Welcome back', style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
                    const SizedBox(height: 4),
                    Text('Sign in to manage your store.', style: context.text.bodyMedium?.copyWith(color: AppColors.muted, height: 1.4)),
                    if (notice != null) ...[const SizedBox(height: 16), Banner2(notice)],
                    const SizedBox(height: 16),
                    if (Env.usesCompanyCode) ...[
                      _field(
                        'Store Code',
                        TextField(
                          controller: _code,
                          textInputAction: TextInputAction.next,
                          textCapitalization: TextCapitalization.characters,
                          autocorrect: false,
                          enableSuggestions: false,
                          maxLength: 20,
                          decoration: const InputDecoration(hintText: 'Enter your store code', counterText: '', prefixIcon: Icon(Icons.storefront_outlined, color: AppColors.accentDeep)),
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                    _field(
                      'Email ID',
                      TextField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.username, AutofillHints.email],
                        decoration: const InputDecoration(hintText: 'Enter your email address', prefixIcon: Icon(Icons.mail_outline_rounded, color: AppColors.accentDeep)),
                      ),
                    ),
                    const SizedBox(height: 16),
                    _field(
                      'Password',
                      TextField(
                        controller: _password,
                        obscureText: _hidden,
                        textInputAction: TextInputAction.done,
                        autofillHints: const [AutofillHints.password],
                        onSubmitted: (_) => _signIn(),
                        decoration: InputDecoration(
                          hintText: 'Enter your password',
                          prefixIcon: const Icon(Icons.lock_outline_rounded, color: AppColors.accentDeep),
                          suffixIcon: IconButton(
                            tooltip: _hidden ? 'Show password' : 'Hide password',
                            onPressed: () => setState(() => _hidden = !_hidden),
                            icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 21, color: AppColors.accentDeep),
                          ),
                        ),
                      ),
                    ),
                    Align(alignment: Alignment.centerRight, child: TextButton(style: _link, onPressed: _busy ? null : _forgot, child: const Text('Forgot password?'))),
                    if (_error != null) ...[const SizedBox(height: 14), Banner2(_error!, tone: Tone.red, icon: Icons.error_outline_rounded)],
                    const SizedBox(height: 8),
                    SizedBox(height: 54, child: BusyButton(label: 'Sign in', next: true, busy: _busy, accent: true, onPressed: _signIn)),
                    const SizedBox(height: 6),
                    const SizedBox(height: 8),
                    Text('Need help? Contact support', textAlign: TextAlign.center, style: context.text.bodyMedium?.copyWith(color: AppColors.muted)),
                    Wrap(alignment: WrapAlignment.center, spacing: 8, children: [
                      TextButton.icon(style: _link, onPressed: () => openLink(context, 'mailto:${Env.supportEmail}'), icon: const Icon(Icons.mail_outline_rounded, size: 19), label: const Text(Env.supportEmail)),
                      TextButton.icon(style: _link, onPressed: () => openLink(context, 'tel:${Env.supportPhone.replaceAll(' ', '')}'), icon: const Icon(Icons.call_outlined, size: 19), label: const Text(Env.supportPhone)),
                    ]),
                    const SizedBox(height: 10),
                    Text('Powered by Nexonweb Solution', textAlign: TextAlign.center, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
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
