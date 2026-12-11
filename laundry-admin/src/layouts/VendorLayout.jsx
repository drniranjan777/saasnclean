import { useState, useEffect, useCallback } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { vendorApi } from '../api/vendor';
import { LOCATION_STORAGE_KEY } from '../api/axios';
import {
  HiOutlineHome, HiOutlineClipboardList, HiOutlineCurrencyRupee, HiOutlineGift, HiOutlineOfficeBuilding,
  HiOutlineIdentification, HiOutlineLogout, HiOutlineMenu, HiOutlineX, HiOutlineCalculator,
} from 'react-icons/hi';
import logoWordmark from '../assets/brand/logo_wordmark.png';
import logoMark from '../assets/brand/logo_mark.png';

const nav = [
  { path: '/vendor', label: 'Dashboard', icon: HiOutlineHome, end: true },
  { path: '/vendor/pos', label: 'Counter (POS)', icon: HiOutlineCalculator },
  { path: '/vendor/orders', label: 'Orders', icon: HiOutlineClipboardList },
  { path: '/vendor/finance', label: 'Finance & Payouts', icon: HiOutlineCurrencyRupee },
  { path: '/vendor/promos', label: 'Promotions', icon: HiOutlineGift },
  { path: '/vendor/stores', label: 'Stores', icon: HiOutlineOfficeBuilding },
  { path: '/vendor/staff', label: 'Staff', icon: HiOutlineIdentification },
];

export default function VendorLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [vendor, setVendor] = useState(null);
  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState(localStorage.getItem(LOCATION_STORAGE_KEY) || '');

  const onStore = useCallback((id) => {
    if (id) localStorage.setItem(LOCATION_STORAGE_KEY, id);
    else localStorage.removeItem(LOCATION_STORAGE_KEY);
    setStoreId(id);
  }, []);

  useEffect(() => {
    vendorApi.me().then((res) => setVendor(res?.data?.vendor || null)).catch(() => {});
    vendorApi.stores().then((res) => {
      const list = Array.isArray(res?.data) ? res.data : (res?.data?.locations || []);
      setStores(list);
      // A location id left in storage by a previous admin session would otherwise be sent
      // as X-Location-Id and scope every request to a store that isn't this vendor's.
      const stored = localStorage.getItem(LOCATION_STORAGE_KEY);
      if (stored && !list.some((s) => s.id === stored)) onStore('');
    }).catch(() => {});
  }, [onStore]);

  const handleLogout = () => { logout(); navigate('/login'); };

  return (
    <div className="flex h-screen bg-gray-50">
      {sidebarOpen && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 w-56 bg-white shadow-lg transition-transform duration-200 lg:translate-x-0 lg:static ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between h-14 px-3 border-b">
          <img src={logoWordmark} alt="NClean" className="h-7 w-auto" />
          <button className="lg:hidden" onClick={() => setSidebarOpen(false)}><HiOutlineX className="w-5 h-5" /></button>
        </div>
        <div className="px-3 py-3 border-b">
          <div className="flex items-center gap-2">
            <img src={logoMark} alt="" className="h-8 w-8" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-secondary truncate">{vendor?.name || 'Vendor'}</p>
              <p className="text-[11px] text-gray-400 truncate">Merchant portal</p>
            </div>
          </div>
        </div>
        <nav className="flex-1 px-2 py-2 overflow-y-auto" style={{ maxHeight: 'calc(100vh - 160px)' }}>
          {nav.map((item) => (
            <NavLink key={item.path} to={item.path} end={item.end} onClick={() => setSidebarOpen(false)}
              className={({ isActive }) => `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors mb-0.5 ${isActive ? 'bg-primary/10 text-secondary' : 'text-gray-600 hover:bg-gray-100'}`}>
              <item.icon className="w-[18px] h-[18px] flex-shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t p-2">
          <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-2.5 py-2 text-[13px] text-red-600 rounded-lg hover:bg-red-50">
            <HiOutlineLogout className="w-[18px] h-[18px]" /><span>Logout</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 bg-white shadow-sm flex items-center justify-between px-4 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-3">
            <button className="lg:hidden text-gray-600" onClick={() => setSidebarOpen(true)}><HiOutlineMenu className="w-6 h-6" /></button>
            <span className="hidden sm:block text-sm text-gray-500">Welcome, <span className="font-medium text-gray-700">{user?.name || 'Vendor'}</span></span>
          </div>
          <div className="flex items-center gap-3">
            {stores.length > 0 && (
              <label className="flex items-center gap-1.5 text-sm text-gray-500">
                <HiOutlineOfficeBuilding className="w-4 h-4 hidden sm:block" />
                <select
                  value={storeId}
                  onChange={(e) => onStore(e.target.value)}
                  className={`max-w-[11rem] px-2.5 py-1.5 border rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40 ${storeId ? 'border-primary bg-primary/10 text-secondary' : 'text-gray-700'}`}
                  aria-label="Store"
                >
                  <option value="">All stores</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive === false ? ' (inactive)' : ''}</option>)}
                </select>
              </label>
            )}
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-sm font-bold text-secondary">{(user?.name || 'V')[0].toUpperCase()}</div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 lg:p-6"><Outlet key={storeId || 'all'} /></main>
      </div>
    </div>
  );
}
