import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { HiOutlineExclamation } from 'react-icons/hi';
import api from '../api/superadmin';
import { OTP_SETTINGS_CHANGED } from '../utils/sms';

/**
 * Shown to Super Admins on every page while the static test OTP is on, so it isn't forgotten. Red when it covers
 * every number, and for a day after it switched itself off because of wrong codes (someone may have been
 * guessing it). Refreshes every minute (it can switch itself off) and right after the OTP settings change.
 */
export default function StaticOtpBanner() {
  const [s, setS] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.get('/otp-settings').then(r => { if (alive) setS(r.data?.staticOtp || null); }).catch(() => {});
    load();
    const timer = setInterval(load, 60 * 1000);
    window.addEventListener(OTP_SETTINGS_CHANGED, load);
    return () => { alive = false; clearInterval(timer); window.removeEventListener(OTP_SETTINGS_CHANGED, load); };
  }, []);
  const guessed = s && !s.enabled && s.offReason === 'wrong_codes' && Date.now() - Date.parse(s.offAt || '') < 24 * 60 * 60 * 1000;
  if (guessed) {
    return (
      <div className="flex items-center gap-2 px-4 lg:px-6 py-2 text-sm flex-shrink-0 bg-red-600 text-white" role="alert">
        <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
        <span className="flex-1">The static test OTP switched itself off after too many wrong codes: someone may have been guessing it.</span>
        <Link to="/superadmin/otp-sms" className="underline font-medium text-white">Review</Link>
      </div>
    );
  }
  if (!s?.active) return null;
  const all = s.scope === 'all';
  const until = s.expiresAt ? ` until ${new Date(s.expiresAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
  return (
    <div className={`flex items-center gap-2 px-4 lg:px-6 py-2 text-sm flex-shrink-0 ${all ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`} role="status">
      <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
      <span className="flex-1">
        {all
          ? <>Static test OTP <b>{s.code}</b> is ON for <b>every number</b>{until}: anyone who knows it can sign in to any account.</>
          : <>Static test OTP <b>{s.code}</b> is on for {s.phones.length} test number{s.phones.length === 1 ? '' : 's'}{until}.</>}
      </span>
      <Link to="/superadmin/otp-sms" className={`underline font-medium ${all ? 'text-white' : 'text-amber-900'}`}>Manage</Link>
    </div>
  );
}
