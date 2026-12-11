import { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { vendorApi } from '../api/vendor';
import { LocationProvider, useLocations } from '../context/LocationContext';
import {
  HiOutlineHome, HiOutlineClipboardList, HiOutlineCurrencyRupee, HiOutlineGift, HiOutlineOfficeBuilding,
  HiOutlineIdentification, HiOutlineLogout, HiOutlineMenu, HiOutlineX, HiOutlineCalculator,
  HiOutlineRefresh, HiOutlineCalendar, HiOutlineInboxIn, HiOutlineUsers, HiOutlineTag,
  HiOutlineCollection, HiOutlineSparkles, HiOutlineUserGroup, HiOutlineCreditCard,
  HiOutlineLocationMarker, HiOutlineCash, HiOutlineCog, HiOutlinePrinter, HiOutlineDocumentText,
  HiOutlineStar,
} from 'react-icons/hi';
import logoWordmark from '../assets/brand/logo_wordmark.png';
import logoMark from '../assets/brand/logo_mark.png';

// The merchant portal mirrors the operations panel's feature set, scoped to this merchant.
// Items flagged `soon` are placeholders for later merchant-parity phases and render disabled;
// each phase turns its items into live links as the scoped pages land. Integrations (payment /
// SMS keys) is deliberately absent — it stays in the Platform (super-admin) console.
const navSections = [
  { title: 'Operations', items: [
    { path: '/vendor', label: 'Dashboard', icon: HiOutlineHome, end: true },
    { path: '/vendor/pos', label: 'Counter (POS)', icon: HiOutlineCalculator },
    { path: '/vendor/orders', label: 'Orders', icon: HiOutlineClipboardList },
    { path: '/vendor/order-status', label: 'Order Status', icon: HiOutlineRefresh },
    { path: '/vendor/schedule-pickup', label: 'Schedule Pickup', icon: HiOutlineCalendar },
    { path: '/vendor/receiving', label: 'Receiving', icon: HiOutlineInboxIn },
    { path: '/vendor/delivery-boys', label: 'Delivery Boys', icon: HiOutlineIdentification },
  ] },
  { title: 'Customers', items: [
    { path: '/vendor/users', label: 'Users', icon: HiOutlineUsers },
    { path: '/vendor/wallet-credits', label: 'Wallet Credits', icon: HiOutlineCurrencyRupee },
  ] },
  { title: 'Catalogue', items: [
    { path: '/vendor/categories', label: 'Categories', icon: HiOutlineTag },
    { path: '/vendor/catalogue', label: 'Items', icon: HiOutlineCollection },
    { path: '/vendor/services', label: 'Services', icon: HiOutlineSparkles },
  ] },
  { title: 'Business', items: [
    { path: '/vendor/stores', label: 'Stores', icon: HiOutlineOfficeBuilding },
    { path: '/vendor/staff', label: 'Staff', icon: HiOutlineUserGroup },
    { path: '/vendor/wallet-packages', label: 'Wallet Packages', icon: HiOutlineCreditCard },
    { path: '/vendor/subscriptions', label: 'Subscriptions', icon: HiOutlineStar },
    { path: '/vendor/promos', label: 'Promotions', icon: HiOutlineGift },
    { path: '/vendor/pincodes', label: 'Serviceable Areas', icon: HiOutlineLocationMarker },
  ] },
  { title: 'Finance', items: [
    { path: '/vendor/finance', label: 'Finance & Payouts', icon: HiOutlineCash },
  ] },
  { title: 'Settings', items: [
    { path: '/vendor/gst-settings', label: 'GST', icon: HiOutlineCog },
    { path: '/vendor/invoice-settings', label: 'Invoice & Printing', icon: HiOutlinePrinter },
    { path: '/vendor/content', label: 'FAQ', icon: HiOutlineDocumentText },
  ] },
];

export default function VendorLayout() {
  const auth = useAuth();
  return (
    <LocationProvider user={auth.user}>
      <LayoutShell auth={auth} />
    </LocationProvider>
  );
}

function LayoutShell({ auth }) {
  const { user, logout } = auth;
  const navigate = useNavigate();
  const { locations, selectedId, setSelectedId } = useLocations();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [vendor, setVendor] = useState(null);

  useEffect(() => {
    vendorApi.me().then((res) => setVendor(res?.data?.vendor || null)).catch(() => {});
  }, []);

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
          {navSections.map((section) => (
            <div key={section.title} className="mb-2">
              <p className="px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider">{section.title}</p>
              {section.items.map((item) => item.soon ? (
                <div key={item.path} title="Coming in a later merchant-panel phase"
                  className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-gray-400 cursor-not-allowed select-none mb-0.5">
                  <span className="flex items-center gap-2.5 truncate"><item.icon className="w-[18px] h-[18px] flex-shrink-0" /><span className="truncate">{item.label}</span></span>
                  <span className="text-[9px] font-semibold bg-gray-100 text-gray-400 px-1.5 py-0.5 rounded">SOON</span>
                </div>
              ) : (
                <NavLink key={item.path} to={item.path} end={item.end} onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) => `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors mb-0.5 ${isActive ? 'bg-primary/10 text-secondary' : 'text-gray-600 hover:bg-gray-100'}`}>
                  <item.icon className="w-[18px] h-[18px] flex-shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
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
            {locations.length > 0 && (
              <label className="flex items-center gap-1.5 text-sm text-gray-500">
                <HiOutlineOfficeBuilding className="w-4 h-4 hidden sm:block" />
                <select
                  value={selectedId || ''}
                  onChange={(e) => setSelectedId(e.target.value || null)}
                  className={`max-w-[11rem] px-2.5 py-1.5 border rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40 ${selectedId ? 'border-primary bg-primary/10 text-secondary' : 'text-gray-700'}`}
                  aria-label="Store"
                >
                  <option value="">All stores</option>
                  {locations.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive === false ? ' (inactive)' : ''}</option>)}
                </select>
              </label>
            )}
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-sm font-bold text-secondary">{(user?.name || 'V')[0].toUpperCase()}</div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 lg:p-6"><Outlet key={selectedId || 'all'} /></main>
      </div>
    </div>
  );
}
