import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { HiOutlineExclamation, HiOutlineLockClosed, HiOutlineLogout } from 'react-icons/hi';
import api, { SUBSCRIPTION_ENDED } from '../api/axios';
import { country, learnCountry, learnNames } from '../i18n';
import { beforeSignOut } from '../utils/signOutGuard';
import SubscriptionPage from '../pages/SubscriptionPage';
import logoWordmark from '../assets/brand/logo_wordmark.png';

/**
 * The business's own subscription with us (trial, Monthly, Yearly). It is checked when the panel opens, when the
 * window is shown again and every half hour; any page refused by the server because it ended asks again at once.
 *
 * It only decides what is shown: the server itself refuses everything once the subscription has ended.
 */
const SubscriptionContext = createContext({ sub: null, reload: () => {} });
export const useSubscription = () => useContext(SubscriptionContext);

const GAP = 60 * 1000;
const WAS_LOCKED = 'admin_was_locked'; // so a locked store opens on the lock screen, not on a page full of errors

export function SubscriptionProvider({ user, onLogout, children }) {
  const [sub, setSub] = useState(null);
  const [waiting, setWaiting] = useState(() => { try { return localStorage.getItem(WAS_LOCKED) === '1'; } catch { return false; } });
  const last = useRef(0);
  const accept = useCallback((data) => {
    setSub(data);
    try { if (data.locked) localStorage.setItem(WAS_LOCKED, '1'); else localStorage.removeItem(WAS_LOCKED); } catch { /* storage may be blocked */ }
    learnCountry(data.country);
  }, []);
  const reload = useCallback(async () => {
    last.current = Date.now();
    try { accept((await api.get('/admin/store-subscription')).data); } catch { /* offline, or an older server: the panel works as it is */ } finally { setWaiting(false); }
  }, [accept]);

  // The items' and services' names in Arabic, for a store where the panel can be in Arabic
  useEffect(() => {
    if (country.arabic) api.get('/admin/catalogue-names').then((r) => learnNames(r.data, true)).catch(() => { /* an older server: the names stay as they are */ });
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(reload, 30 * 60 * 1000);
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - last.current > GAP) reload(); };
    const onEnded = () => { if (Date.now() - last.current > 3000) reload(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener(SUBSCRIPTION_ENDED, onEnded);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); window.removeEventListener(SUBSCRIPTION_ENDED, onEnded); };
  }, [reload]);

  const logout = async () => { if (await beforeSignOut()) onLogout(); };

  return (
    <SubscriptionContext.Provider value={{ sub, reload, accept }}>
      {sub?.locked ? <LockScreen user={user} onLogout={logout} /> : waiting ? null : children}
    </SubscriptionContext.Provider>
  );
}

/** Instead of the whole panel, once the subscription has ended: the owner renews, everyone else is told who can */
function LockScreen({ user, onLogout }) {
  const owner = user?.role === 'admin';
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 lg:px-6">
        <img src={logoWordmark} alt="NClean POS" className="h-7 w-auto" />
        <button type="button" onClick={onLogout} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50"><HiOutlineLogout className="w-[18px] h-[18px]" aria-hidden="true" />Logout</button>
      </header>
      <main className="p-4 lg:p-8 max-w-5xl mx-auto">
        {owner ? <SubscriptionPage /> : (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto mt-10">
            <HiOutlineLockClosed className="w-10 h-10 mx-auto text-slate-400" aria-hidden="true" />
            <h1 className="mt-3 text-xl font-bold text-secondary">The store's subscription has ended</h1>
            <p className="mt-2 text-sm text-slate-600">Please ask the owner to renew it. Your orders and customers are safe, and everything opens again as soon as it is renewed.</p>
          </div>
        )}
      </main>
    </div>
  );
}

/** Above every page in the last 7 days (staff: the last 3), so nobody is surprised by the lock */
export function SubscriptionBanner({ role }) {
  const { sub } = useSubscription();
  const { pathname } = useLocation();
  const owner = role === 'admin';
  if (!sub?.warn || sub.locked || pathname === '/subscription' || (!owner && sub.daysLeft > 3)) return null;
  const { daysLeft: days } = sub;
  const urgent = days <= 2;
  const trial = sub.status === 'trial';
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 lg:px-6 py-2.5 text-sm flex-shrink-0 border-b ${urgent ? 'bg-red-600 border-red-600 text-white' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
      <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
      <p className="flex-1 min-w-[14rem]">
        <b>{trial
          ? (days === 0 ? 'Your free trial ends today.' : days === 1 ? 'Your free trial ends tomorrow.' : `Your free trial ends in ${days} days.`)
          : (days === 0 ? 'Your subscription ends today.' : days === 1 ? 'Your subscription ends tomorrow.' : `Your subscription ends in ${days} days.`)}</b>{' '}
        {owner ? 'Renew it so the panel and the app keep working.' : 'Please remind the owner to renew it.'}
      </p>
      {owner && <Link to="/subscription" className={`px-3.5 py-1.5 rounded-lg font-semibold ${urgent ? 'bg-white text-red-700' : 'bg-amber-600 text-white hover:bg-amber-700'}`}>Renew now</Link>}
    </div>
  );
}
