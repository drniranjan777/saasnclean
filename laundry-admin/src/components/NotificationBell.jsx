import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HiOutlineBell, HiOutlineVolumeOff, HiOutlineVolumeUp } from 'react-icons/hi';
import { orderTime, useNewOrders } from '../context/NewOrdersContext';
import { useLocations } from '../context/LocationContext';
import { formatDate, rupees } from '../utils/orderStatus';

/** "just now", "5 mins ago", "2 hrs ago", "3 days ago", then the date */
const timeAgo = (ms, now = Date.now()) => {
  if (!ms) return '';
  const mins = Math.max(0, Math.floor((now - ms) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(new Date(ms).toISOString());
};

const badgeText = (count) => (count > 99 ? '99+' : String(count));

/** Bulk pickups are priced after pickup: show that instead of ₹0 */
const amount = (order) => (order.bookingType === 'bulk_pickup' && !(Number(order.total) > 0) ? 'To be billed' : rupees(order.total));

/** On/off switch for the new-order ring (same look as the app's other switches) */
function SoundSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${checked ? 'bg-primary' : 'bg-gray-300'}`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  );
}

/** Top-bar button that turns the new-order ring on or off (on phones the bell's panel has the switch instead) */
export function SoundToggleButton() {
  const { soundOn, toggleSound } = useNewOrders();
  const label = `Ring for new orders: ${soundOn ? 'on' : 'off'}`;
  return (
    <button
      type="button"
      onClick={toggleSound}
      title={label}
      aria-label={label}
      className={`hidden sm:inline-flex p-2 rounded-lg hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${soundOn ? 'text-secondary' : 'text-gray-400'}`}
    >
      {soundOn ? <HiOutlineVolumeUp className="w-5 h-5" /> : <HiOutlineVolumeOff className="w-5 h-5" />}
    </button>
  );
}

/**
 * Bell with the number of new orders in the store picked in the header: app orders the store has not scheduled a
 * pickup for yet (confirmed, or still waiting for the online payment). Opens a panel with the latest few; picking one
 * opens it on the Orders page. It shakes while a new order rings, and opening it stops the ring.
 */
export default function NotificationBell() {
  const { count, latest, soundOn, toggleSound, ringing, silence } = useNewOrders();
  const { selectedId, isManager } = useLocations() || {};
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  const uid = useId();
  const panelId = `${uid}-panel`;
  const hintId = `${uid}-hint`;

  // A click outside or Escape closes the panel
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const openOrder = (order) => {
    setOpen(false);
    navigate(`/orders?q=${encodeURIComponent(order.orderNumber)}&open=${order.id}`);
  };

  const rows = latest.slice(0, 5);
  const now = Date.now();
  // The tab's pick, not the store found in the list: with the list not loaded it is still one store's orders
  const allStores = !isManager && !selectedId; // isManager: any branch role (one store)

  return (
    <div ref={boxRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (!open || ringing) silence(); // looking at the new orders (or clicking while it rings) answers the ring
          setOpen(!open);
        }}
        aria-label={`New orders: ${count}${ringing ? ', ringing' : ''}`}
        title={ringing ? `New orders: ${count} (click to stop the ringing)` : `New orders: ${count}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        className={`relative p-1.5 sm:p-2 rounded-lg hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${open ? 'bg-gray-100 text-secondary' : 'text-gray-600'}`}
      >
        <HiOutlineBell className={`w-5 h-5 origin-top ${ringing ? 'text-primary motion-safe:animate-bell-ring' : ''}`} />
        {count > 0 && (
          <span aria-hidden="true" className="absolute top-0.5 right-0.5 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-[1.125rem] text-center ring-2 ring-white">
            {badgeText(count)}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="New orders"
          aria-describedby={hintId}
          className="fixed left-3 right-3 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[22rem] max-w-[calc(100vw-1.5rem)] bg-white rounded-xl shadow-lg border z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-secondary">New orders</p>
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-secondary text-xs font-semibold flex-shrink-0">{count}</span>
            </div>
            <p id={hintId} className="mt-0.5 text-xs text-gray-500">App orders waiting for a pickup to be scheduled</p>
          </div>

          {rows.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">No new orders right now</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto divide-y">
              {rows.map((o) => {
                const placed = orderTime(o);
                // Card / UPI order whose online payment is not done yet: still pending, or confirmed by the store
                // before the customer paid
                const unpaid = o.status === 'pending' || (o.orderType === 'online' && o.bookingType !== 'bulk_pickup'
                  && ['card', 'upi'].includes(o.paymentMethod) && !['paid', 'refunded'].includes(o.paymentStatus));
                return (
                  <li key={o.id}>
                    <button type="button" onClick={() => openOrder(o)} className="w-full text-left px-4 py-2.5 flex items-center gap-3 hover:bg-gray-50 focus:outline-none focus-visible:bg-primary/10">
                      <span title={`#${o.orderNumber}`} className="font-mono text-sm font-semibold text-gray-800 max-w-[7.5rem] truncate flex-shrink-0">#{o.orderNumber}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-gray-800 truncate">{o.customerName || 'Customer'}</span>
                        <span className="flex items-center gap-1.5 min-w-0 text-xs text-gray-500">
                          {unpaid && (
                            <span className="flex-shrink-0 px-1.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold leading-4" title="The online payment is not done yet">
                              Payment pending
                            </span>
                          )}
                          <span className="truncate" title={placed ? new Date(placed).toLocaleString('en-IN') : undefined}>
                            {[timeAgo(placed, now), allStores && o.location?.name].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </span>
                      <span className="text-sm font-medium text-gray-700 flex-shrink-0">{amount(o)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <Link to="/orders?tab=new" onClick={() => setOpen(false)} className="block px-4 py-2 text-xs font-medium text-secondary bg-gray-50 border-t hover:bg-gray-100">
            View all new orders
          </Link>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t">
            <span aria-hidden="true" className="flex items-center gap-2 text-sm text-gray-700">
              {soundOn ? <HiOutlineVolumeUp className="w-4 h-4 text-secondary" /> : <HiOutlineVolumeOff className="w-4 h-4 text-gray-400" />}
              Ring for new orders
            </span>
            <SoundSwitch checked={soundOn} onChange={toggleSound} label="Ring for new orders" />
          </div>
        </div>
      )}
    </div>
  );
}
