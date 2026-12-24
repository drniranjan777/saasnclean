import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HiOutlineArrowLeft, HiOutlineSearch, HiOutlineX } from 'react-icons/hi';
import api from '../api/axios';
import { useLocations } from '../context/LocationContext';
import { formatDate, statusBadge, statusLabel } from '../utils/orderStatus';

const MIN_CHARS = 2;
const SHOWN = 6;

/** Is the key press inside something you type into (so the "/" shortcut leaves it alone)? */
const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/**
 * Header search: order number, invoice number, customer name or mobile, in the store picked in the header
 * (a branch manager's own store). Shows the best matches as you type; Enter (or "See all") opens the Orders page
 * with every match, and picking a match opens that order there. "/" jumps to the box (except on the POS page,
 * where "/" searches items).
 */
export default function OrderSearch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const { selectedId, current, isManager } = useLocations();
  const [text, setText] = useState('');
  const [result, setResult] = useState(null); // { q, scope, orders, total } for the text last searched
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false); // the results panel
  const [active, setActive] = useState(-1); // highlighted row (keyboard or mouse)
  const [mobile, setMobile] = useState(false); // the full-width bar on small screens
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const latest = useRef(0);
  const q = text.trim();
  // Results belong to the store picked when they were fetched: the tab's pick (what the API client sends), not the
  // store found in the list, which is missing while the list is not loaded
  const scope = selectedId || (isManager ? 'mine' : 'all');
  const allStores = !isManager && !selectedId;

  // Search a moment after the last key (or a store change); only the newest answer is shown
  useEffect(() => {
    if (q.replace(/^#/, '').length < MIN_CHARS) { setResult(null); setLoading(false); return undefined; }
    setLoading(true);
    const id = ++latest.current;
    const t = setTimeout(() => {
      api.get('/bookings', { params: { search: q, limit: SHOWN, page: 1 } })
        .then((r) => { if (id === latest.current) { setResult({ q, scope, orders: r.data?.bookings || [], total: r.data?.total || 0 }); setActive(-1); } })
        .catch(() => { if (id === latest.current) setResult({ q, scope, orders: [], total: 0, failed: true }); })
        .finally(() => { if (id === latest.current) setLoading(false); });
    }, 250);
    return () => clearTimeout(t);
  }, [q, scope]);

  // The phone bar is hidden until opened: focus its box as soon as it shows
  useLayoutEffect(() => { if (mobile) inputRef.current?.focus(); }, [mobile]);

  // "/" focuses the search; a click outside closes the results
  useEffect(() => {
    const onKey = (e) => {
      if (pathRef.current.startsWith('/pos')) return; // the POS page's own item-search shortcut
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(document.activeElement)) {
        e.preventDefault();
        setMobile(true);
        setOpen(true);
        inputRef.current?.focus();
      }
    };
    const onClick = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) { setOpen(false); setMobile(false); } };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, []);

  const close = () => { setOpen(false); setMobile(false); setActive(-1); inputRef.current?.blur(); };
  const done = () => { setText(''); setResult(null); close(); };
  const openOrder = (order) => { navigate(`/orders?q=${encodeURIComponent(order.orderNumber)}&open=${order.id}`); done(); };
  const seeAll = () => { if (q) { navigate(`/orders?q=${encodeURIComponent(q)}`); done(); } };

  const fresh = result?.q === q && result.scope === scope;
  const orders = fresh ? result.orders : [];
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // typing with an input method (IME)
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(orders.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(-1, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0 && orders[active]) openOrder(orders[active]); else seeAll(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } // not also a dialog's or the POS page's Escape
  };
  // Focus moving out of the box (Tab, a shortcut) closes the results; clicks are handled by the mousedown listener
  const onBlur = (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setMobile(false); setActive(-1); }
  };

  const where = isManager ? (current?.name || 'your store') : allStores ? 'all stores' : (current?.name || 'the selected store');
  const showPanel = open && q.replace(/^#/, '').length >= MIN_CHARS;
  const activeId = showPanel && active >= 0 && orders[active] ? `order-opt-${active}` : undefined;
  const message = !showPanel ? ''
    : loading && orders.length === 0 ? 'Searching…'
      : fresh && result.failed ? 'Search failed. Press Enter to try on the Orders page.'
        : orders.length === 0 ? (loading ? 'Searching…' : `No orders match “${q}” in ${where}.`)
          : `${result.total} order${result.total === 1 ? '' : 's'} found`;
  const keepFocus = (e) => e.preventDefault(); // a click on a result mustn't blur the box before it lands

  return (
    <div className="flex-none md:flex-1 md:min-w-0 flex justify-end md:justify-center">
      <button type="button" className="md:hidden p-2 text-gray-600" onClick={() => { setMobile(true); setOpen(true); }} aria-label="Search orders">
        <HiOutlineSearch className="w-5 h-5" />
      </button>

      <div ref={boxRef} onBlur={onBlur}
        className={`${mobile ? 'fixed inset-x-0 top-0 z-40 h-14 px-3 bg-white shadow flex' : 'hidden'} md:relative md:flex md:h-auto md:px-0 md:shadow-none md:z-auto items-center gap-2 w-full md:max-w-md`}>
        <button type="button" className="md:hidden p-1 text-gray-500" onClick={close} aria-label="Close search"><HiOutlineArrowLeft className="w-5 h-5" /></button>
        <div className="relative flex-1">
          <HiOutlineSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            value={text}
            onChange={(e) => { setText(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search orders: #, invoice, name or mobile"
            aria-label="Search orders"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showPanel && orders.length > 0}
            aria-controls="order-search-results"
            aria-activedescendant={activeId}
            autoComplete="off"
            maxLength={100}
            className="w-full pl-9 pr-14 py-2 bg-gray-50 border rounded-lg text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/40 [&::-webkit-search-cancel-button]:hidden"
          />
          {text
            ? <button type="button" onClick={() => { setText(''); inputRef.current?.focus(); }} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600" aria-label="Clear search"><HiOutlineX className="w-4 h-4" /></button>
            : <kbd className="hidden md:block absolute right-2 top-1/2 -translate-y-1/2 px-1.5 text-[11px] text-gray-400 border rounded">/</kbd>}
          <span role="status" aria-live="polite" className="sr-only">{message}</span>

          {showPanel && (
            <div className="absolute left-0 right-0 md:right-auto md:w-full md:min-w-[22rem] top-full mt-1 bg-white rounded-xl shadow-lg border z-50 overflow-hidden">
              {orders.length === 0
                ? <p className={`px-4 py-3 text-sm ${fresh && result.failed ? 'text-red-600' : 'text-gray-500'}`}>{message}</p>
                : (
                  <ul id="order-search-results" role="listbox" aria-label="Matching orders" className="max-h-[60vh] overflow-y-auto divide-y" onMouseLeave={() => setActive(-1)}>
                    {orders.map((o, i) => (
                      <li key={o.id} id={`order-opt-${i}`} role="option" aria-selected={i === active}>
                        <button type="button" tabIndex={-1} onMouseDown={keepFocus} onMouseEnter={() => setActive(i)} onClick={() => openOrder(o)}
                          className={`w-full text-left px-4 py-2.5 flex items-center gap-3 ${i === active ? 'bg-primary/10' : 'hover:bg-gray-50'}`}>
                          <span title={`#${o.orderNumber}`} className="font-mono text-sm font-semibold text-gray-800 min-w-[3.5rem] max-w-[7.5rem] truncate flex-shrink-0">#{o.orderNumber}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm text-gray-800 truncate">{o.customerName || 'Walk-in customer'}</span>
                            <span className="block text-xs text-gray-500 truncate">
                              {[o.customerPhone, o.invoiceNumber, formatDate(o.createdAt || o.created_at), allStores && o.location?.name].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="text-right flex-shrink-0">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${statusBadge(o.status)}`}>{statusLabel(o.status)}</span>
                            <span className="block text-xs text-gray-600 mt-0.5">₹{Number(o.total || 0).toLocaleString('en-IN')}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              {orders.length > 0 && (
                <button type="button" tabIndex={-1} onMouseDown={keepFocus} onClick={seeAll} className="w-full px-4 py-2 text-xs text-secondary bg-gray-50 border-t hover:bg-gray-100 text-left">
                  {result.total > orders.length ? `See all ${result.total} matches` : 'Open in Orders'} for “{q}” in {where}
                  {active < 0 && <span className="text-gray-400"> (Enter)</span>}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
