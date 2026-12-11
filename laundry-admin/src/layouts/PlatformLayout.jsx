import { useState } from 'react';
import { Outlet, NavLink, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import {
  HiOutlineViewGrid, HiOutlineOfficeBuilding, HiOutlineCreditCard, HiOutlineCurrencyRupee,
  HiOutlineGift, HiOutlineChartBar, HiOutlineLogout, HiOutlineMenu, HiOutlineX,
  HiOutlineExternalLink, HiOutlineSparkles, HiOutlineKey,
} from 'react-icons/hi';
import logoMark from '../assets/brand/logo_mark.png';

// The Platform console (super_admin only). Deliberately styled apart from the blue
// operations panel — dark slate shell — so it reads as a separate, higher-privilege area.
// Items flagged `soon` are placeholders for later SA phases and render disabled.
const navItems = [
  { path: '/platform', label: 'Overview', icon: HiOutlineViewGrid, end: true },
  { path: '/platform/vendors', label: 'Vendors', icon: HiOutlineOfficeBuilding },
  { path: '/platform/plans', label: 'Subscription Plans', icon: HiOutlineCreditCard },
  { path: '/platform/finance', label: 'Finance & Payouts', icon: HiOutlineCurrencyRupee },
  { path: '/platform/offers', label: 'Platform Offers', icon: HiOutlineGift },
  { path: '/platform/reports', label: 'Reports', icon: HiOutlineChartBar },
  { path: '/platform/integrations', label: 'Payment & OTP', icon: HiOutlineKey },
];

export default function PlatformLayout() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const handleLogout = () => { logout(); navigate('/login'); };

  return (
    <div className="flex h-screen bg-slate-100">
      {open && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 w-60 bg-slate-900 text-slate-200 flex flex-col transition-transform duration-200 lg:translate-x-0 lg:static ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between h-14 px-4 border-b border-slate-700/60">
          <div className="flex items-center gap-2">
            <img src={logoMark} alt="NClean" className="h-7 w-7" />
            <div className="leading-tight">
              <p className="text-sm font-semibold text-white">Platform</p>
              <p className="text-[10px] text-slate-400 uppercase tracking-wider">Super Admin</p>
            </div>
          </div>
          <button className="lg:hidden text-slate-300" onClick={() => setOpen(false)}><HiOutlineX className="w-5 h-5" /></button>
        </div>

        <nav className="flex-1 px-2 py-3 overflow-y-auto">
          {navItems.map((item) => item.soon ? (
            <div key={item.path} title="Coming in a later phase"
              className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[13px] text-slate-500 cursor-not-allowed select-none">
              <span className="flex items-center gap-2.5"><item.icon className="w-[18px] h-[18px]" />{item.label}</span>
              <span className="text-[9px] font-semibold bg-slate-700/60 text-slate-300 px-1.5 py-0.5 rounded">SOON</span>
            </div>
          ) : (
            <NavLink key={item.path} to={item.path} end={item.end} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${isActive ? 'bg-indigo-500/20 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
              <item.icon className="w-[18px] h-[18px]" />{item.label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-700/60 p-2 space-y-1">
          <Link to="/" className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-slate-300 rounded-lg hover:bg-slate-800">
            <HiOutlineExternalLink className="w-[18px] h-[18px]" />Operations panel
          </Link>
          <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-red-300 rounded-lg hover:bg-red-500/10">
            <HiOutlineLogout className="w-[18px] h-[18px]" />Logout
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 bg-white shadow-sm flex items-center justify-between px-4 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-3">
            <button className="lg:hidden text-gray-600" onClick={() => setOpen(true)}><HiOutlineMenu className="w-6 h-6" /></button>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <HiOutlineSparkles className="w-4 h-4 text-indigo-500" />Platform Console
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:block text-sm text-gray-500">{user?.name || 'Super Admin'}</span>
            <div className="w-8 h-8 rounded-full bg-indigo-500/15 flex items-center justify-center text-sm font-bold text-indigo-700">
              {(user?.name || 'S')[0].toUpperCase()}
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 lg:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
