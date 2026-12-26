import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../api/axios';
import { findCompany, readCompany, STORE_COMPANY, usesCompanyCode } from '../api/company';
import { isArabic, setLanguage, tServer } from '../i18n';
import CompanyCodeField from '../components/CompanyCodeField';
import logoFull from '../assets/brand/logo_full.png';

// The email's link: ?code=… and, after #, a pass that works once. Read before it is taken out of the address below.
const QUERY = new URLSearchParams(window.location.search);
const PASS = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
const INPUT = 'w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none';
const BUTTON = 'w-full py-3 bg-primary text-white rounded-xl font-medium hover:bg-primary-dark disabled:opacity-50 transition-colors';

const said = (err, text) => tServer(err?.message || err?.error || text);
/** Where to ask: the server of the code's company */
const serverOf = async (code) => (usesCompanyCode ? { baseURL: (await findCompany(code)).apiUrl } : undefined);

function Card({ title, children }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8">
        <img src={logoFull} alt="NClean POS" className="w-64 mx-auto" />
        <h1 className="mt-6 mb-4 text-center text-lg font-semibold text-gray-900">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** "Forgot password?": an email with a link goes to the owner, manager or staff member */
export function ForgotPasswordPage() {
  const [code, setCode] = useState(() => (QUERY.get('code') || readCompany(STORE_COMPANY)?.code || '').slice(0, 20));
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState('');

  const send = async (e) => {
    e.preventDefault();
    if (usesCompanyCode && !code.trim()) { toast.error('Enter your Company Code'); return; }
    if (!email.trim()) { toast.error('Enter your email'); return; }
    setBusy(true);
    try {
      await api.post('/admin/password/forgot', { email: email.trim(), language: isArabic ? 'ar' : 'en' }, await serverOf(code));
      setSentTo(email.trim());
    } catch (err) {
      toast.error(said(err, 'The link could not be sent. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <Card title="Check your email">
        <p role="status" className="text-sm text-gray-600 text-center">If this email has an account at this store, a link to choose a new password is on its way. It works for 30 minutes.</p>
        <p dir="ltr" className="mt-3 text-center font-medium text-gray-900 break-all">{sentTo}</p>
        <p className="mt-3 text-sm text-gray-600 text-center">Nothing there? Look in the spam folder, and check the email and the Company Code.</p>
        <Link to="/login" className={`${BUTTON} mt-6 block text-center`}>Back to login</Link>
        <button type="button" onClick={() => setSentTo('')} className="mt-4 mx-auto block text-sm text-primary hover:underline">Try another email</button>
      </Card>
    );
  }
  return (
    <Card title="Forgot your password?">
      <p className="mb-5 text-sm text-gray-600 text-center">Enter the email you log in with. We send you a link to choose a new password.</p>
      <form onSubmit={send}>
        <CompanyCodeField value={code} onChange={setCode} className="focus:ring-2 focus:ring-primary focus:border-primary" />
        <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="forgot-email">Email</label>
        <input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className={`${INPUT} mb-6`} />
        <button type="submit" disabled={busy} className={BUTTON}>{busy ? 'Sending…' : 'Send the link'}</button>
      </form>
      <Link to="/login" className="mt-5 block text-center text-sm text-primary hover:underline">Back to login</Link>
    </Card>
  );
}

/** The page the email's link opens */
export function ResetPasswordPage() {
  const code = QUERY.get('code') || '';
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // The language of the email, once; the pass stays in the address, as this reloads the page
    if (QUERY.get('lang') === 'ar' && !isArabic) {
      const to = new URL(window.location.href);
      to.searchParams.delete('lang');
      window.history.replaceState(window.history.state, '', to.pathname + to.search + to.hash);
      setLanguage('ar');
    }
    // A newer link opened in this tab differs only after the #
    const reload = () => window.location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  const save = async (e) => {
    e.preventDefault();
    if (password.length < 8) { setError('The password needs at least 8 characters'); return; }
    if (password !== again) { setError('The two passwords are not the same'); return; }
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/password/reset', { token: PASS, password }, await serverOf(code));
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search); // the pass is used
      setDone(true);
    } catch (err) {
      setError(said(err, 'The password could not be changed. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const forgot = `/forgot-password${code ? `?code=${encodeURIComponent(code)}` : ''}`;
  if (done) {
    return (
      <Card title="Password changed">
        <p role="status" className="text-sm text-gray-600 text-center">Use your new password in the store panel and in the owner app.</p>
        <Link to={`/login${code ? `?code=${encodeURIComponent(code)}` : ''}`} reloadDocument className={`${BUTTON} mt-6 block text-center`}>Login</Link>
      </Card>
    );
  }
  if (!PASS || (usesCompanyCode && !code)) {
    return (
      <Card title="This link is not complete">
        <p className="text-sm text-gray-600 text-center">Open the link in the email again, or ask for a new one.</p>
        <Link to={forgot} reloadDocument className={`${BUTTON} mt-6 block text-center`}>Send a new link</Link>
      </Card>
    );
  }
  return (
    <Card title="Choose a new password">
      <form onSubmit={save}>
        <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="new-password">New password</label>
        <input id="new-password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus placeholder="At least 8 characters" className={`${INPUT} mb-4`} />
        <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="same-password">The same password again</label>
        <input id="same-password" type={show ? 'text' : 'password'} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" className={INPUT} />
        <label className="mt-3 flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> <span>Show password</span></label>
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className={`${BUTTON} mt-6`}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
      <Link to={forgot} reloadDocument className="mt-5 block text-center text-sm text-primary hover:underline">Send a new link</Link>
    </Card>
  );
}
