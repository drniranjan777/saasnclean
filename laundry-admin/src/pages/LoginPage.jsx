import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import api, { forgetStorePick, SIGNOUT_REASON_KEY } from '../api/axios';
import toast from 'react-hot-toast';
import logoFull from '../assets/brand/logo_full.png';
import { isStoreRole } from '../utils/roles';
import { isArabic, setLanguage } from '../i18n';
import CompanyCodeField from '../components/CompanyCodeField';
import { findCompany, readCompany, saveCompany, STORE_COMPANY, usesCompanyCode, websiteAccounts } from '../api/company';

// From ncleanpos.com into a trial store: ?code=…&lang=… and, after #, a pass that signs its owner in once
const TICKET = new URLSearchParams(window.location.hash.slice(1)).get('ticket');
const LANG = new URLSearchParams(window.location.search).get('lang');

export default function LoginPage() {
  const [code, setCode] = useState(() => (new URLSearchParams(window.location.search).get('code') || readCompany(STORE_COMPANY)?.code || '').slice(0, 20)); // ?code= comes from ncleanpos.com
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(() => !!TICKET && window.location.hash.includes('ticket='));
  const opened = useRef(false);
  // Why the panel just signed this tab out (api/axios.js), shown once: read here, cleared after the first render
  const [signOutReason] = useState(() => {
    try { return sessionStorage.getItem(SIGNOUT_REASON_KEY) || ''; } catch { return ''; }
  });
  const { login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    try { sessionStorage.removeItem(SIGNOUT_REASON_KEY); } catch { /* storage may be blocked */ }
  }, []);

  // "Log in" on the Arabic website. Taken out of the address first, so this happens once.
  useEffect(() => {
    if (opening || LANG !== 'ar' || isArabic) return;
    const to = new URL(window.location.href);
    to.searchParams.delete('lang');
    window.history.replaceState(window.history.state, '', to.pathname + to.search);
    setLanguage('ar');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The company first: the token belongs to its server. A store picked at another company means nothing here.
  const enter = (company, data) => {
    if (company && company.code !== readCompany(STORE_COMPANY)?.code) forgetStorePick();
    saveCompany(STORE_COMPANY, company);
    login(data.token, data.user);
  };

  useEffect(() => {
    if (!opening || opened.current) return;
    opened.current = true;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search); // the pass doesn't stay in the address
    (async () => {
      try {
        const company = usesCompanyCode ? await findCompany(code) : null;
        const res = await api.post('/admin/trial-login', { ticket: TICKET }, company ? { baseURL: company.apiUrl } : undefined);
        enter(company, res.data);
        navigate('/orders', { replace: true });
        if (['ar', 'en'].includes(LANG) && (LANG === 'ar') !== isArabic) setTimeout(() => setLanguage(LANG));
      } catch (err) {
        toast.error(err?.message || err?.error || 'Log in with your email and password');
        setOpening(false);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = async (e) => {
    e.preventDefault();
    if (usesCompanyCode && !code.trim()) {
      toast.error('Enter your Company Code');
      return;
    }
    if (!email || !password) {
      toast.error('Enter email and password');
      return;
    }
    setLoading(true);
    try {
      const company = usesCompanyCode ? await findCompany(code) : null;
      const res = await api.post('/admin/login', { email, password }, company ? { baseURL: company.apiUrl } : undefined);
      // The server only signs in store users; this keeps any other account from landing on a panel it can't use
      if (!isStoreRole(res.data?.user?.role)) {
        toast.error('This account can\'t use the store panel');
        return;
      }
      enter(company, res.data);
      toast.success('Login successful!');
      navigate('/orders');
    } catch (err) {
      console.error('Login error:', err);
      toast.error(err?.message || err?.error || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  if (opening) {
    return <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-gray-50 px-4" role="status"><img src={logoFull} alt="NClean POS" className="w-64" /><p className="text-gray-600">Opening your store…</p></div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8">
        <div className="text-center mb-8">
          <img src={logoFull} alt="NClean POS" className="w-64 mx-auto" />
          <p className="text-sm text-gray-500 mt-3">Store panel</p>
        </div>

        {signOutReason && (
          <p role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {signOutReason}
          </p>
        )}

        <form onSubmit={handleLogin}>
          <CompanyCodeField value={code} onChange={setCode} className="focus:ring-2 focus:ring-primary focus:border-primary" />
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none"
            />
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-primary text-white rounded-xl font-medium hover:bg-primary-dark disabled:opacity-50 transition-colors"
          >
            {loading ? 'Logging in...' : 'Login'}
          </button>
          <Link to={`/forgot-password${code.trim() ? `?code=${encodeURIComponent(code.trim())}` : ''}`} reloadDocument className="mt-4 block text-center text-sm font-medium text-primary hover:underline">Forgot password?</Link>
        </form>
        {usesCompanyCode && <p className="mt-5 text-center text-xs text-gray-500">Your Company Code is in the message we sent you with your login details.</p>}
        {usesCompanyCode && websiteAccounts() && <p className="mt-2 text-center text-xs text-gray-500">Signed up for a free trial on our website? <a href={websiteAccounts()} className="text-primary underline">Log in there</a></p>}
        {isArabic && <button type="button" lang="en" onClick={() => setLanguage('en')} className="mt-5 mx-auto block text-sm text-primary hover:underline">{/* i18n-ignore */ 'English'}</button>}
      </div>
    </div>
  );
}
