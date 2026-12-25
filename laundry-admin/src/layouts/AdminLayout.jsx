import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Outlet, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../api/axios';
import { websiteLogin } from '../api/company';
import { useAuth } from '../hooks/useAuth';
import { useStoreSession } from '../hooks/useStoreSession';
import {
  HiOutlineHome, HiOutlineUserGroup, HiOutlineTag, HiOutlineCreditCard, HiOutlineStar, HiOutlineGift,
  HiOutlineLocationMarker, HiOutlineDocumentText, HiOutlineLogout, HiOutlineMenu, HiOutlineX, HiOutlineCollection,
  HiOutlineIdentification, HiOutlineCurrencyRupee, HiOutlineCog, HiOutlineOfficeBuilding,
  HiOutlineCalendar, HiOutlinePrinter, HiOutlineSparkles, HiOutlineChevronDown, HiOutlineCheck,
  HiOutlineChartBar, HiOutlineBadgeCheck, HiOutlineDesktopComputer, HiOutlineTranslate,
} from 'react-icons/hi';
import { HiOutlineBuildingStorefront } from 'react-icons/hi2';
import { LocationProvider, useLocations } from '../context/LocationContext';
import { SubscriptionBanner, SubscriptionProvider, useSubscription } from '../context/SubscriptionContext';
import { isArabic, setLanguage } from '../i18n';
import { canInstall, install, watchInstall } from '../pwa';
import NotificationBell, { SoundToggleButton } from '../components/NotificationBell';
import { NewOrdersProvider, useNewOrders } from '../context/NewOrdersContext';
import { can, roleLabel } from '../utils/roles';
import { beforeSignOut } from '../utils/signOutGuard';
import logoWordmark from '../assets/brand/logo_wordmark.png';
import logoMark from '../assets/brand/logo_mark.png';

// The top bar's own links. cap: the capability (utils/roles.js) a role needs to see it; the routes in App.jsx check
// the same capability, and the API refuses the rest.
const MAIN_LINKS = [
  { path: '/pos', label: 'Billing', cap: 'orders.create' },
  { path: '/orders', label: 'Orders', cap: 'orders.view', newBadge: true },
  { path: '/receiving', label: 'Receiving', cap: 'receiving' },
  { path: '/customers', label: 'Customers', cap: 'customers.view' },
  { path: '/invoices', label: 'Invoices', cap: 'invoices.view' },
  { path: '/history', label: 'History', cap: 'orders.view' },
];

// Everything else, under More
const MORE_GROUPS = [
  { title: 'Operations', items: [
    { path: '/dashboard', label: 'Dashboard', icon: HiOutlineHome, cap: 'dashboard' },
    { path: '/reports', label: 'Reports', icon: HiOutlineChartBar, cap: 'reports' },
    { path: '/schedule-pickup', label: 'Schedule pickup', icon: HiOutlineCalendar, cap: 'schedulePickup' },
    { path: '/delivery-boys', label: 'Delivery partners', icon: HiOutlineIdentification, cap: 'partners.view' },
    { path: '/team', label: 'Team', icon: HiOutlineUserGroup, cap: 'team' },
  ]},
  { title: 'Customers', items: [
    { path: '/wallet-credits', label: 'Wallet credits', icon: HiOutlineCurrencyRupee, cap: 'business' },
  ]},
  { title: 'Catalogue', items: [
    { path: '/categories', label: 'Categories', icon: HiOutlineTag, cap: 'catalogue' },
    { path: '/catalogue', label: 'Items', icon: HiOutlineCollection, cap: 'catalogue' },
    { path: '/services', label: 'Services', icon: HiOutlineSparkles, cap: 'catalogue' },
  ]},
  { title: 'Business', items: [
    { path: '/locations', label: 'Locations', icon: HiOutlineOfficeBuilding, cap: 'business' },
    { path: '/wallet-packages', label: 'Wallet packages', icon: HiOutlineCreditCard, cap: 'business' },
    { path: '/subscriptions', label: 'Subscriptions', icon: HiOutlineStar, cap: 'business' },
    { path: '/promo-codes', label: 'Promo codes', icon: HiOutlineGift, cap: 'business' },
    { path: '/pincodes', label: 'Serviceable areas', icon: HiOutlineLocationMarker, cap: 'business' },
  ]},
  { title: 'Settings', items: [
    { path: '/gst-settings', label: 'GST', icon: HiOutlineCog, cap: 'settings' },
    { path: '/online-payments', label: 'Online payments', icon: HiOutlineCreditCard, cap: 'settings' },
    { path: '/subscription', label: 'Your subscription', icon: HiOutlineBadgeCheck, cap: 'settings' },
    { path: '/content', label: 'Content & FAQ', icon: HiOutlineDocumentText, cap: 'settings' },
    { path: '/invoice-settings', label: 'Invoice & printing', icon: HiOutlinePrinter, cap: 'invoiceSettings' },
  ]},
];

const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
const badgeText = (n) => (n > 99 ? '99+' : String(n));

/** "Nikhil Kumar" → "NK"; falls back to the email's first letter */
const initialsOf = (user) => {
  const words = String(user?.name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length) return words.slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return (String(user?.email || '?')[0] || '?').toUpperCase();
};

/** Is this page (or a page under it, e.g. /receiving/123) the one open? */
const onPath = (pathname, path) => pathname === path || pathname.startsWith(`${path}/`);

/** Links and buttons a dropdown's arrow keys move between */
const itemsOf = (el) => (el ? [...el.querySelectorAll('a[href], button:not([disabled])')] : []);

/**
 * Open / closed state of a top-bar dropdown. It closes on a click outside, Escape (focus goes back to its button),
 * tabbing out of it and on navigation. Arrow Down / Up on the button open it and move into it; inside, the arrow
 * keys, Home and End move between its links and buttons (Tab works as usual).
 */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const focusOnOpen = useRef(null); // 'first' | 'last': opened from the keyboard, so focus moves into the panel
  const { pathname, search } = useLocation();

  useEffect(() => { setOpen(false); }, [pathname, search]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    const items = itemsOf(panelRef.current);
    (focusOnOpen.current === 'last' ? items[items.length - 1] : items[0])?.focus();
    focusOnOpen.current = null;
  }, [open]);

  const onButtonKeyDown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const where = e.key === 'ArrowUp' ? 'last' : 'first';
    if (open) {
      const items = itemsOf(panelRef.current);
      (where === 'last' ? items[items.length - 1] : items[0])?.focus();
    } else {
      focusOnOpen.current = where;
      setOpen(true);
    }
  };

  const onPanelKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = itemsOf(panelRef.current);
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement);
    let next;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % items.length;
    else next = at <= 0 ? items.length - 1 : at - 1;
    items[next].focus();
  };

  // Focus left the dropdown (Tab past its last item, or into the page): close. A click on nothing focusable gives
  // no new focus target; the click-outside check handles that.
  const onBlur = (e) => {
    if (e.relatedTarget && boxRef.current && !boxRef.current.contains(e.relatedTarget)) setOpen(false);
  };

  return { open, setOpen, boxRef, buttonRef, panelRef, onButtonKeyDown, onPanelKeyDown, onBlur };
}

export default function AdminLayout() {
  const auth = useAuth();
  // The level and store the owner set on the Team page apply without signing out (checked on load and tab focus)
  useStoreSession(auth.user, auth.logout);
  // New-order alerts (bell, toast, ring) are for the people who accept app orders: Workshop Staff don't get them,
  // and their panel never polls for them
  const alerts = can(auth.user?.role, 'orders.accept');
  // Our Super Admin sees how often a customer's WhatsApp is opened from an order; the message itself is the store's own
  useEffect(() => {
    const count = (e) => { if (e.target.closest?.('a[href^="https://wa.me/"]')) api.post('/admin/whatsapp-opened').catch(() => {}); };
    document.addEventListener('click', count);
    return () => document.removeEventListener('click', count);
  }, []);
  // Once the business's subscription has ended, a lock screen takes the place of everything inside
  return (
    <SubscriptionProvider user={auth.user} onLogout={() => { const website = websiteLogin(auth.user?.role); auth.logout(); if (website) window.location.replace(website); }}>
      <LocationProvider user={auth.user}>
        <NewOrdersProvider enabled={alerts}>
          <LayoutShell auth={auth} alerts={alerts} />
        </NewOrdersProvider>
      </LocationProvider>
    </SubscriptionProvider>
  );
}

/**
 * The store the panel shows. The owner picks one, or All stores (every page reloads for the pick); branch staff
 * see their own store's name, read-only.
 */
function StorePicker() {
  const { locations, selectedId, setSelectedId, current, isManager } = useLocations();
  const menu = useDropdown();
  const uid = useId();
  const label = isManager ? (current?.name || 'My store') : selectedId ? (current?.name || 'Selected store') : 'All stores';
  const chip = 'inline-flex items-center gap-2 min-w-0 px-2 sm:px-2.5 py-1.5 rounded-lg text-sm sm:text-[15px] font-medium text-slate-800';

  if (isManager) {
    return (
      <span className={chip} title={`Your store: ${label}`}>
        <HiOutlineBuildingStorefront className="w-5 h-5 flex-shrink-0 text-slate-600" aria-hidden="true" />
        <span className="truncate max-w-[8rem] sm:max-w-[14rem]">{label}</span>
      </span>
    );
  }

  const pick = (id) => {
    menu.setOpen(false);
    menu.buttonRef.current?.focus();
    if ((id || null) !== (selectedId || null)) setSelectedId(id);
  };
  const options = [{ id: null, name: 'All stores', isActive: true }, ...locations];

  return (
    <div ref={menu.boxRef} className="relative min-w-0" onBlur={menu.onBlur}>
      <button
        ref={menu.buttonRef}
        type="button"
        onClick={() => menu.setOpen(!menu.open)}
        onKeyDown={menu.onButtonKeyDown}
        aria-expanded={menu.open}
        aria-controls={menu.open ? `${uid}-stores` : undefined}
        aria-label={`Store: ${label}. Change store`}
        title="Change store"
        className={`${chip} max-w-full hover:bg-slate-100 ${menu.open ? 'bg-slate-100' : ''} ${focusRing}`}
      >
        <HiOutlineBuildingStorefront className="w-5 h-5 flex-shrink-0 text-slate-600" aria-hidden="true" />
        <span className="truncate max-w-[7rem] sm:max-w-[14rem]">{label}</span>
        <HiOutlineChevronDown className={`w-4 h-4 flex-shrink-0 text-slate-500 transition-transform ${menu.open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {menu.open && (
        <div
          ref={menu.panelRef}
          id={`${uid}-stores`}
          onKeyDown={menu.onPanelKeyDown}
          className="absolute left-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] max-h-[60vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-40"
        >
          <p className="px-3.5 pt-1 pb-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Store</p>
          {options.map((l) => {
            const on = (l.id || null) === (selectedId || null);
            return (
              <button
                key={l.id || 'all'}
                type="button"
                onClick={() => pick(l.id)}
                aria-current={on ? 'true' : undefined}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm ${on ? 'text-secondary font-semibold bg-primary/5' : 'text-slate-700 hover:bg-slate-50'} focus:outline-none focus-visible:bg-primary/10`}
              >
                <span className="flex-1 min-w-0 truncate">{l.name}</span>
                {!l.isActive && <span className="flex-shrink-0 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">Inactive</span>}
                {on && <HiOutlineCheck className="w-4 h-4 flex-shrink-0 text-primary" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Red count of new app orders, beside Orders */
function NewCount({ count }) {
  if (!(count > 0)) return null;
  return (
    <span className="ml-1.5 min-w-[1.25rem] px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none text-center">
      {badgeText(count)}<span className="sr-only"> new</span>
    </span>
  );
}

/** More ▾: the pages that aren't in the bar, grouped, only those the role may open */
function MoreMenu({ groups }) {
  const menu = useDropdown();
  const uid = useId();
  const { pathname } = useLocation();
  const active = groups.some(g => g.items.some(i => onPath(pathname, i.path)));
  // Columns by how many groups there are, so a branch user's short list isn't a wide empty panel
  const layout = groups.length >= 3 ? 'w-[40rem] columns-3' : groups.length === 2 ? 'w-[28rem] columns-2' : 'w-60';

  return (
    <div ref={menu.boxRef} className="relative h-full flex items-center" onBlur={menu.onBlur}>
      <button
        ref={menu.buttonRef}
        type="button"
        onClick={() => menu.setOpen(!menu.open)}
        onKeyDown={menu.onButtonKeyDown}
        aria-expanded={menu.open}
        aria-controls={menu.open ? `${uid}-more` : undefined}
        className={`relative h-full flex items-center gap-1 px-1.5 xl:px-3 text-sm xl:text-[15px] ${active ? 'text-secondary font-semibold' : 'text-slate-700 font-medium hover:text-secondary'} ${focusRing} rounded-md`}
      >
        More
        <HiOutlineChevronDown className={`w-4 h-4 transition-transform ${menu.open ? 'rotate-180' : ''}`} aria-hidden="true" />
        {active && <span aria-hidden="true" className="absolute left-1.5 right-1.5 xl:left-3 xl:right-3 bottom-3 h-0.5 rounded-full bg-primary" />}
      </button>
      {menu.open && (
        <div
          ref={menu.panelRef}
          id={`${uid}-more`}
          onKeyDown={menu.onPanelKeyDown}
          className={`absolute right-0 top-full -mt-1 max-w-[calc(100vw-1.5rem)] bg-white rounded-xl border border-slate-200 shadow-lg p-3 gap-x-4 z-40 ${layout}`}
        >
          {groups.map((g) => (
            <div key={g.title} className="break-inside-avoid mb-2">
              <p className="px-2.5 pt-1 pb-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">{g.title}</p>
              <ul>
                {g.items.map((item) => (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      onClick={() => menu.setOpen(false)}
                      className={({ isActive }) => `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm ${isActive ? 'bg-primary/10 text-secondary font-semibold' : 'text-slate-700 hover:bg-slate-50'} focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50`}
                    >
                      <item.icon className="w-[18px] h-[18px] flex-shrink-0 text-slate-500" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Avatar with the signed-in user's initials: name, role, store and Logout */
function AccountMenu({ user, onLogout }) {
  const menu = useDropdown();
  const uid = useId();
  const { current, isManager, selectedId } = useLocations();
  const installable = useSyncExternalStore(watchInstall, canInstall);
  const arabic = useSubscription().sub?.country?.arabic || isArabic;
  const store = isManager ? (current?.name || user?.location?.name || 'My store') : selectedId ? (current?.name || 'Selected store') : 'All stores';
  const name = user?.name || 'Signed in';

  return (
    <div ref={menu.boxRef} className="relative" onBlur={menu.onBlur}>
      <button
        ref={menu.buttonRef}
        type="button"
        onClick={() => menu.setOpen(!menu.open)}
        onKeyDown={menu.onButtonKeyDown}
        aria-expanded={menu.open}
        aria-controls={menu.open ? `${uid}-account` : undefined}
        aria-label={`Account: ${name}`}
        title={name}
        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-primary/10 text-secondary text-sm font-bold flex items-center justify-center hover:bg-primary/20 ${focusRing}`}
      >
        {initialsOf(user)}
      </button>
      {menu.open && (
        <div
          ref={menu.panelRef}
          id={`${uid}-account`}
          onKeyDown={menu.onPanelKeyDown}
          className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-1.5rem)] bg-white rounded-xl border border-slate-200 shadow-lg z-40 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-100">
            <p className="font-semibold text-secondary truncate">{name}</p>
            {user?.email && <p className="text-xs text-slate-500 truncate">{user.email}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary-dark text-xs font-semibold">{roleLabel(user?.role)}</span>
              <span className="inline-flex items-center gap-1 min-w-0 text-xs text-slate-600">
                <HiOutlineBuildingStorefront className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">{store}</span>
              </span>
            </div>
          </div>
          {arabic && (
            <button type="button" onClick={() => setLanguage(isArabic ? 'en' : 'ar')} lang={isArabic ? 'en' : 'ar'}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
              <HiOutlineTranslate className="w-[18px] h-[18px] text-slate-500" aria-hidden="true" />{isArabic ? /* i18n-ignore */ 'English' : /* i18n-ignore */ 'العربية'}
            </button>
          )}
          {installable && (
            <button type="button" onClick={() => { menu.setOpen(false); install(); }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
              <HiOutlineDesktopComputer className="w-[18px] h-[18px] text-slate-500" aria-hidden="true" />Install the app on this computer
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 focus:outline-none focus-visible:bg-red-50"
          >
            <HiOutlineLogout className="w-[18px] h-[18px]" aria-hidden="true" />Logout
          </button>
        </div>
      )}
    </div>
  );
}

/** Phones and tablets (below lg): the same links and groups, in a full-width panel under the bar */
function MobileNav({ links, groups, newOrders, onClose, menuButtonRef }) {
  const panelRef = useRef(null);
  useEffect(() => {
    itemsOf(panelRef.current)[0]?.focus();
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      onClose();
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, menuButtonRef]);

  const linkClass = ({ isActive }) => `flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm ${isActive ? 'bg-primary/10 text-secondary font-semibold' : 'text-slate-700 hover:bg-slate-50'} focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50`;

  return (
    <div className="lg:hidden fixed inset-x-0 top-16 bottom-0 z-30 bg-slate-900/30" onClick={onClose}>
      <nav
        id="mobile-nav"
        ref={panelRef}
        aria-label="Main"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border-b border-slate-200 shadow-lg max-h-full overflow-y-auto px-3 sm:px-4 py-3"
      >
        {/* Six links (Counter Staff five): three a row on phones (two on the narrowest), one row from 640 px. Workshop Staff have three. */}
        <ul className={`grid gap-1.5 pb-3 border-b border-slate-100 ${links.length > 5 ? 'grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-6' : links.length > 3 ? 'grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-5' : 'grid-cols-3'}`}>
          {links.map((l) => (
            <li key={l.path}>
              <NavLink to={l.path} onClick={onClose} className={({ isActive }) => `${linkClass({ isActive })} justify-center text-[15px] min-[360px]:px-1.5 sm:px-3`}>
                {l.label}{l.newBadge && <NewCount count={newOrders} />}
              </NavLink>
            </li>
          ))}
        </ul>
        {groups.map((g) => (
          <div key={g.title} className="pt-3">
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">{g.title}</p>
            <ul className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 gap-0.5">
              {g.items.map((item) => (
                <li key={item.path}>
                  <NavLink to={item.path} onClick={onClose} className={linkClass}>
                    <item.icon className="w-[18px] h-[18px] flex-shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

function LayoutShell({ auth, alerts }) {
  const { user, logout } = auth;
  const role = user?.role;
  const { selectedId } = useLocations();
  const { count: newOrders } = useNewOrders();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const handleLogout = async () => {
    if (!await beforeSignOut()) return; // e.g. a bill that could not be put on hold
    const website = websiteLogin(role);
    logout();
    if (website) window.location.replace(website); else navigate('/login');
  };

  const links = MAIN_LINKS.filter(l => can(role, l.cap));
  const groups = MORE_GROUPS
    .map(g => ({ ...g, items: g.items.filter(i => can(role, i.cap)) }))
    .filter(g => g.items.length > 0);

  // Any navigation closes the phone menu
  useEffect(() => { setMobileOpen(false); }, [pathname, search]);

  return (
    <div className="flex flex-col h-screen bg-slate-50">
      {/* z-40: its dropdowns open over the phone menu (z-30); page dialogs (z-40 / z-50, later in the page) still cover it */}
      <header className="relative z-40 h-16 flex-shrink-0 bg-white border-b border-slate-200">
        <div className="h-full flex items-center gap-1.5 sm:gap-3 px-3 sm:px-4 lg:px-6">
          {/* Left: menu (phones), logo, store */}
          <button
            ref={menuButtonRef}
            type="button"
            className={`lg:hidden relative -ml-1 p-2 rounded-lg text-slate-600 hover:bg-slate-100 flex-shrink-0 ${focusRing}`}
            onClick={() => setMobileOpen(o => !o)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
          >
            {mobileOpen ? <HiOutlineX className="w-6 h-6" aria-hidden="true" /> : <HiOutlineMenu className="w-6 h-6" aria-hidden="true" />}
            {/* New orders wait under the closed menu: a red dot (the count is on Orders inside) */}
            {!mobileOpen && newOrders > 0 && <span aria-hidden="true" className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white" />}
          </button>
          <Link to="/orders" className={`flex-shrink-0 rounded-md ${focusRing}`} title="Orders">
            <img src={logoWordmark} alt="NClean POS" className="hidden sm:block h-7 w-auto" />
            <img src={logoMark} alt="NClean POS" className="sm:hidden h-8 w-8" />
          </Link>
          <span aria-hidden="true" className="hidden sm:block h-8 w-px bg-slate-200 mx-1 flex-shrink-0" />
          <StorePicker />

          {/* Centre: the main links and More (desktop; tighter below 1280 px, where six links leave the store name little room) */}
          <nav aria-label="Main" className="hidden lg:flex flex-1 h-full items-stretch justify-center xl:gap-2 2xl:gap-5">
            {links.map((l) => (
              <NavLink
                key={l.path}
                to={l.path}
                className={({ isActive }) => `relative flex items-center px-1.5 xl:px-3 text-sm xl:text-[15px] rounded-md ${isActive ? 'text-secondary font-semibold' : 'text-slate-700 font-medium hover:text-secondary'} ${focusRing}`}
              >
                {({ isActive }) => (
                  <>
                    {l.label}
                    {l.newBadge && <NewCount count={newOrders} />}
                    {isActive && <span aria-hidden="true" className="absolute left-1.5 right-1.5 xl:left-3 xl:right-3 bottom-3 h-0.5 rounded-full bg-primary" />}
                  </>
                )}
              </NavLink>
            ))}
            {groups.length > 0 && <MoreMenu groups={groups} />}
          </nav>
          <div className="flex-1 lg:hidden" />

          {/* Right: ring on/off, bell (not for Workshop Staff), account */}
          <div className="flex items-center gap-0.5 sm:gap-2 flex-shrink-0">
            {alerts && <SoundToggleButton />}
            {alerts && <NotificationBell />}
            <AccountMenu user={user} onLogout={handleLogout} />
          </div>
        </div>
      </header>

      <SubscriptionBanner role={role} />

      {mobileOpen && <MobileNav links={links} groups={groups} newOrders={newOrders} onClose={closeMobile} menuButtonRef={menuButtonRef} />}

      {/* relative: absolutely placed bits inside pages (e.g. the cards' sr-only "(overdue)" labels) must stay inside this
          scrolling box; otherwise they stretch the whole page and a second, outer scrollbar scrolls into blank space */}
      <main className="relative flex-1 min-h-0 overflow-y-auto p-4 lg:p-6"><Outlet key={selectedId || 'all'} /></main>
    </div>
  );
}
