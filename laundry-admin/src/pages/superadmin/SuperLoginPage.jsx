import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineShieldCheck } from 'react-icons/hi';
import superApi, { goHome, readHome } from '../../api/superadmin';
import { useSuperAuth } from '../../hooks/useSuperAuth';
import logoFull from '../../assets/brand/logo_full.png';
import CompanyCodeField from '../../components/CompanyCodeField';
import { findCompany, readCompany, saveCompany, SUPER_COMPANY, usesCompanyCode } from '../../api/company';

// From our list of stores: ?code=… and, after #, a pass that signs in once
const TICKET = new URLSearchParams(window.location.hash.slice(1)).get('ticket');

/** Super Admin sign-in: its own page and accounts; store admins and branch managers sign in at /login */
export default function SuperLoginPage() {
  const [code, setCode] = useState(() => (new URLSearchParams(window.location.search).get('code') || readCompany(SUPER_COMPANY)?.code || '').slice(0, 20)) // ?code= comes from the list of stores;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(() => !!TICKET && window.location.hash.includes('ticket='));
  const opened = useRef(false);
  const { token, login } = useSuperAuth();
  const navigate = useNavigate();

  const enter = async (path, body) => {
    const company = usesCompanyCode ? await findCompany(code) : null;
    const res = await superApi.post(path, body, company ? { baseURL: company.apiUrl } : undefined);
    saveCompany(SUPER_COMPANY, company);
    login(res.data.token, res.data.user);
    navigate('/superadmin', { replace: true });
  };
  useEffect(() => {
    if (!opening || opened.current) return;
    opened.current = true;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search); // the pass doesn't stay in the address
    enter('/pass/login', { ticket: TICKET }).catch((err) => {
      toast.error(err?.message || 'The store could not be opened');
      if (readHome()) setTimeout(goHome, 2500); // back to our own list
      else setOpening(false);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (opening) return <div className="min-h-screen flex items-center justify-center bg-slate-900 text-slate-200" role="status">Opening the store…</div>;
  if (token) return <Navigate to="/superadmin" replace />;

  const handleLogin = async (e) => {
    e.preventDefault();
    if (usesCompanyCode && !code.trim()) { toast.error('Enter the Company Code'); return; }
    if (!email || !password) { toast.error('Enter email and password'); return; }
    setLoading(true);
    try {
      await enter('/login', { email, password });
    } catch (err) {
      toast.error(err?.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8">
        <div className="text-center mb-8">
          <img src={logoFull} alt="NClean POS" className="w-56 mx-auto" />
          <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-700 mt-3">
            <HiOutlineShieldCheck className="w-4 h-4" />Super Admin
          </p>
        </div>
        <form onSubmit={handleLogin}>
          <CompanyCodeField value={code} onChange={setCode} className="focus:ring-2 focus:ring-slate-500 focus:border-slate-500" />
          <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="sa-email">Email</label>
          <input id="sa-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
            className="w-full px-4 py-3 mb-4 border rounded-xl focus:ring-2 focus:ring-slate-500 focus:border-slate-500 outline-none" />
          <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="sa-password">Password</label>
          <input id="sa-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
            className="w-full px-4 py-3 mb-6 border rounded-xl focus:ring-2 focus:ring-slate-500 focus:border-slate-500 outline-none" />
          <button type="submit" disabled={loading} className="w-full py-3 bg-slate-800 text-white rounded-xl font-medium hover:bg-slate-900 disabled:opacity-50 transition-colors">
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <p className="text-center text-xs text-gray-400 mt-6">This page is only for NClean’s own team. Store owner or manager? <Link to={`/login${code ? `?code=${encodeURIComponent(code)}` : ''}`} className="underline">Store sign-in</Link></p>
      </div>
    </div>
  );
}
