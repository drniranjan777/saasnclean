import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { HiOutlineChartBar, HiOutlineChatAlt2, HiOutlineCreditCard, HiOutlineGlobeAlt, HiOutlineKey, HiOutlineLogout, HiOutlineMenu, HiOutlineLink, HiOutlineNewspaper, HiOutlineOfficeBuilding, HiOutlinePhone, HiOutlinePhotograph, HiOutlineShieldCheck, HiOutlineUserAdd, HiOutlineUserRemove, HiOutlineX } from 'react-icons/hi';
import superApi, { goHome, readHome } from '../api/superadmin';
import { learnCountry } from '../i18n';
import { useSuperAuth } from '../hooks/useSuperAuth';
import { readCompany, SUPER_COMPANY, usesCompanyCode } from '../api/company';
import StaticOtpBanner from '../components/StaticOtpBanner';
import logoWordmark from '../assets/brand/logo_wordmark.png';

const NAV = [
  { title: 'This store', items: [
    { path: '/superadmin/store', label: 'Store subscription', icon: HiOutlineOfficeBuilding },
  ] },
  { title: 'Reports', items: [
    { path: '/superadmin/reports', label: 'Reports', icon: HiOutlineChartBar },
  ] },
  { title: 'Settings', items: [
    { path: '/superadmin/otp-sms', label: 'OTP & SMS', icon: HiOutlineChatAlt2 },
    { path: '/superadmin/integrations', label: 'Integrations', icon: HiOutlineKey },
  ] },
];

// Shown on the server that keeps our own website
const WEBSITE = { title: 'Website', items: [
  { path: '/superadmin/website/demos', label: 'Demo requests', icon: HiOutlinePhone },
  { path: '/superadmin/website/stores', label: 'Stores', icon: HiOutlineOfficeBuilding },
  { path: '/superadmin/website/payments', label: 'Payments', icon: HiOutlineCreditCard },
  { path: '/superadmin/website/icons', label: 'Icons', icon: HiOutlinePhotograph },
  { path: '/superadmin/website/pages', label: 'Pages', icon: HiOutlineGlobeAlt },
  { path: '/superadmin/website/blog', label: 'Blog', icon: HiOutlineNewspaper },
  { path: '/superadmin/website/settings', label: 'Menus and contact', icon: HiOutlineLink },
  { path: '/superadmin/website/deletions', label: 'Account deletion', icon: HiOutlineUserRemove },
  { path: '/superadmin/website/accounts', label: 'Trial sign-ups', icon: HiOutlineUserAdd },
] };

/** Super Admin panel: its own sign-in (/superadmin/login), apart from the store admin panel */
export default function SuperAdminLayout() {
  const { token, user, logout } = useSuperAuth();
  const [open, setOpen] = useState(false);
  const [website, setWebsite] = useState(false);
  const [centralSms, setCentralSms] = useState(false); // a store: its SMS is sent and set up by us
  const navigate = useNavigate();
  // Prices in this panel follow the store's country
  useEffect(() => { if (token) superApi.get('/store-account').then((r) => learnCountry(r.data.country)).catch(() => {}); }, [token]);
  useEffect(() => { if (token) superApi.get('/website').then((r) => { setWebsite(!!r.data?.enabled); setCentralSms(!!r.data?.centralSms); }).catch(() => {}); }, [token]); // a client's older server has no website
  if (!token) return <Navigate to="/superadmin/login" replace />;
  const settled = NAV.map((s) => ({ ...s, items: s.items.map((i) => (centralSms && i.path.endsWith('/otp-sms') ? { ...i, label: 'Test OTP' } : i)) }));
  const handleLogout = () => { logout(); navigate('/superadmin/login', { replace: true }); };

  return (
    <div className="flex h-screen bg-gray-50">
      {open && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-30 w-60 bg-slate-900 text-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between h-14 px-4 border-b border-slate-700">
          <div className="flex items-center gap-2">
            <img src={logoWordmark} alt="NClean POS" className="h-6 w-auto bg-white rounded px-1 py-0.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">Super Admin</span>
          </div>
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><HiOutlineX className="w-5 h-5" /></button>
        </div>
        <nav className="flex-1 px-2 py-3 overflow-y-auto">
          {(website ? [WEBSITE, ...settled] : settled).map(section => (
            <div key={section.title} className="mb-3">
              <p className="px-2 py-1 text-[10px] font-bold text-slate-500 uppercase tracking-wider">{section.title}</p>
              {section.items.map(item => (
                <NavLink key={item.path} to={item.path} onClick={() => setOpen(false)}
                  className={({ isActive }) => `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${isActive ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
                  <item.icon className="w-[18px] h-[18px] flex-shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-slate-700 p-2">
          <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-2.5 py-2 text-[13px] text-red-300 rounded-lg hover:bg-slate-800">
            <HiOutlineLogout className="w-[18px] h-[18px]" /><span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 bg-white shadow-sm flex items-center justify-between px-4 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-3">
            <button className="lg:hidden text-gray-600" onClick={() => setOpen(true)} aria-label="Open menu"><HiOutlineMenu className="w-6 h-6" /></button>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><HiOutlineShieldCheck className="w-4 h-4" />Super Admin · {usesCompanyCode ? readCompany(SUPER_COMPANY)?.name : 'all stores'}</span>
          </div>
          {readHome() && !website ? <button type="button" onClick={goHome} className="px-3 py-1.5 border rounded-lg text-sm font-medium text-slate-700 whitespace-nowrap">Back to NClean</button> : <span className="text-sm text-gray-500 truncate">{user?.email}</span>}
        </header>
        <StaticOtpBanner />
        <main className="flex-1 overflow-y-auto p-4 lg:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
