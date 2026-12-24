import { telLink } from '../../utils/phone';
import { ltr, own } from '../../i18n';
import { Link } from 'react-router-dom';
import {
  HiOutlineCheck, HiOutlineCheckCircle, HiOutlineClipboardList, HiOutlineDocumentText, HiOutlineEye, HiOutlineInboxIn,
  HiOutlineLocationMarker, HiOutlineOfficeBuilding, HiOutlinePencilAlt, HiOutlinePhone, HiOutlinePlay, HiOutlineReply,
  HiOutlineTruck, HiOutlineUserAdd, HiOutlineX, HiOutlineCalculator, HiOutlineDeviceMobile, HiOutlineCalendar,
  HiOutlineExclamation, HiOutlineUser,
} from 'react-icons/hi';
import { FaWhatsapp } from 'react-icons/fa';
import MenuButton from './MenuButton';
import { CORRECTIONS, statusBadge, statusLabel, paymentBadge, rupees, formatDate } from '../../utils/orderStatus';
import { can } from '../../utils/roles';
import {
  avatarTone, canDoMove, formatPhone, initials, isNewOrder, isUnbilled, itemsSummary, mobileDigits, pieceCount, placeOf, timeAgo,
  whatsappLink,
} from './helpers';

/** A clothes hanger (no hanger in the icon set) */
export function HangerIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 7.5a2 2 0 1 0-2-2" />
      <path d="M12 7.5v1.2L3.3 15.4A1.6 1.6 0 0 0 4.3 18.3h15.4a1.6 1.6 0 0 0 1-2.9L12 8.7" />
    </svg>
  );
}

const PRE_PICKUP = ['pending', 'confirmed', 'pickup_scheduled'];
const DONE = ['delivered', 'collected', 'cancelled'];

/**
 * What a card (and a list row) offers for an order: a main next step, a second button and the rest under "More".
 * Only moves the backend allows for the status (utils/orderStatus TRANSITIONS) are offered, and only the ones that
 * make sense for the order: no pickup steps for store orders, a pickup is scheduled with a partner (never just a
 * status), and an unbilled bulk pickup is billed before it leaves the store.
 * Each action is also limited to what the signed-in role may do (utils/roles can / canMove; the server refuses the
 * rest too). `role` defaults to the old isAdmin flag (admin, else branch manager) for callers that don't pass it.
 */
export function orderActions(booking, { isAdmin, role: roleIn, storeName, onMove, onDialog, onDetails }) {
  const role = roleIn || (isAdmin ? 'admin' : 'manager');
  const s = booking.status;
  const id = booking.id;
  const isStore = booking.orderType === 'offline';
  const isBulk = booking.bookingType === 'bulk_pickup';
  const unbilled = isUnbilled(booking);
  const mobile = mobileDigits(booking.customerPhone);
  const wa = whatsappLink(booking, storeName);
  const move = (key, to, label, icon, tone) => (canDoMove(role, s, to) ? { key, label, icon, tone, onClick: () => onMove(booking, to) } : null);
  const talks = can(role, 'customers.view'); // calling / messaging customers is front-desk work

  // Delivery partners: app orders until handed over; store orders only once they leave for delivery
  const canAssign = isStore ? ['ready', 'out_for_delivery'].includes(s) : !['delivered', 'collected', 'cancelled', 'ready_for_pickup'].includes(s);
  const schedulesPickup = !isStore && PRE_PICKUP.includes(s);

  const A = {
    details: { key: 'details', label: 'View details', icon: HiOutlineEye, onClick: () => onDetails(booking) },
    history: { key: 'history', label: 'Order history', icon: HiOutlineClipboardList, onClick: () => onDialog('history', booking) },
    // The billing page is open to every store role; it hides pricing and payments from roles without billing
    bill: s !== 'cancelled' && (can(role, 'billing')
      ? { key: 'bill', label: DONE.includes(s) ? 'Bill & invoice' : 'Garments & bill', short: DONE.includes(s) ? 'Invoice' : 'Bill', icon: HiOutlineDocumentText, to: `/billing/${id}` }
      : { key: 'bill', label: 'Garments & tags', short: 'Garments', icon: HiOutlineDocumentText, to: `/billing/${id}` }),
    receive: can(role, 'receiving') && !isStore && ['picked_up', 'in_process'].includes(s) && !booking.verificationStatus && { key: 'receive', label: 'Receive at store', short: 'Receive', icon: HiOutlineInboxIn, to: `/receiving/${id}` },
    approve: can(role, 'receiving.approve') && booking.verificationStatus === 'discrepancy' && !DONE.includes(s) && { key: 'approve', label: 'Approve count', icon: HiOutlineExclamation, to: `/receiving/${id}` },
    billItems: can(role, 'billing') && isBulk && booking.paymentStatus !== 'paid' && ['picked_up', 'in_process', 'ready'].includes(s)
      && { key: 'billItems', label: unbilled ? 'Bill items' : 'Edit bill', icon: HiOutlineCalculator, onClick: () => onDialog('bill', booking) },
    assign: canAssign && can(role, schedulesPickup ? 'orders.accept' : 'orders.handover') && {
      key: 'assign',
      label: schedulesPickup ? (booking.driverId ? 'Change pickup boy' : 'Assign pickup boy') : (booking.driverId ? 'Change delivery partner' : 'Assign delivery partner'),
      short: schedulesPickup && !booking.driverId ? 'Schedule' : (booking.driverId ? 'Reassign' : 'Assign'),
      icon: schedulesPickup ? HiOutlineCalendar : HiOutlineUserAdd,
      onClick: () => onDialog('assign', booking),
    },
    // Edit the pickup date / slot and the due date / time (the board card's pencil)
    schedule: can(role, 'orders.schedule') && !DONE.includes(s) && { key: 'schedule', label: 'Edit dates', icon: HiOutlineCalendar, onClick: () => onDialog('schedule', booking) },
    call: talks && mobile && { key: 'call', label: 'Call', icon: HiOutlinePhone, href: telLink(mobile) },
    notify: talks && wa && { key: 'notify', label: 'Notify', menuLabel: 'Notify on WhatsApp', icon: FaWhatsapp, href: wa },
    correct: can(role, 'orders.correct') && CORRECTIONS[s] && { key: 'correct', label: 'Correct status', icon: HiOutlinePencilAlt, onClick: () => onDialog('correct', booking) },
    cancel: !DONE.includes(s) && canDoMove(role, s, 'cancelled') && { key: 'cancel', label: 'Cancel order', icon: HiOutlineX, danger: true, onClick: () => onDialog('reason', booking, 'cancelled') },
  };

  let primary;
  let secondary = [];
  let moves = [];
  // Accepting a new app order and choosing its pickup boy in one go (the board card accepts first, then assigns)
  const accept = A.assign && !booking.driverId && {
    ...A.assign, key: 'assign', label: 'Accept & assign pickup boy', short: 'Accept', icon: HiOutlineCheck, tone: 'success',
  };
  // (any step may be missing for this role: `||` falls through to the next one, and Details is the last resort)
  switch (s) {
    case 'pending': { // online payment not done yet: the store follows it up, then schedules the pickup
      // Confirming keeps it in New and opens the confirmed steps (e.g. the customer brought the clothes in)
      const confirm = move('confirm', 'confirmed', 'Confirm order (payment sorted)', HiOutlineCheck);
      primary = accept || A.assign || confirm;
      secondary = [A.call, A.notify];
      moves = [confirm];
      break;
    }
    case 'confirmed':
      if (isStore) {
        primary = move('start', 'in_process', 'Start cleaning', HiOutlinePlay);
        secondary = [A.bill];
      } else {
        primary = accept || A.assign;
        secondary = [A.call];
        moves = [move('pickedUp', 'picked_up', 'Customer dropped off (picked up)', HiOutlineInboxIn), move('start', 'in_process', 'Start cleaning', HiOutlinePlay)];
      }
      break;
    case 'pickup_scheduled': {
      const pickedUp = move('pickedUp', 'picked_up', 'Mark picked up', HiOutlineInboxIn);
      if (!isStore && !booking.driverId && A.assign) { // its partner was taken off (e.g. moved to another store)
        primary = A.assign;
        moves = [pickedUp];
      } else primary = pickedUp;
      secondary = [A.call];
      break;
    }
    case 'picked_up': {
      const start = move('start', 'in_process', 'Start cleaning', HiOutlinePlay);
      if (unbilled && A.billItems) { primary = A.billItems; moves = [start]; } else primary = start;
      secondary = [A.receive, A.bill];
      break;
    }
    case 'in_process': {
      const ready = move('ready', 'ready', 'Mark ready', HiOutlineCheckCircle, 'success');
      if (unbilled && A.billItems) { primary = A.billItems; moves = [ready]; } else primary = ready;
      secondary = [A.receive, A.bill];
      break;
    }
    case 'ready': {
      const delivery = move('outForDelivery', 'out_for_delivery', 'Send for delivery', HiOutlineTruck);
      const shop = move('readyForPickup', 'ready_for_pickup', isStore ? 'Ready for pickup' : 'Ready for pickup at shop', HiOutlineOfficeBuilding);
      if (unbilled && A.billItems) { // bill first; the ways out stay under More (a bill can be ₹0)
        primary = A.billItems;
        secondary = [A.call];
        moves = isStore ? [shop, delivery] : [delivery, shop];
        break;
      }
      primary = (isStore ? shop : delivery) || shop || delivery;
      moves = [isStore ? delivery : shop];
      secondary = [A.notify, A.call];
      break;
    }
    case 'out_for_delivery':
      primary = can(role, 'orders.handover') && { key: 'delivered', label: 'Mark delivered', icon: HiOutlineCheckCircle, tone: 'success', onClick: () => onMove(booking, 'delivered') };
      secondary = [A.call, A.notify];
      moves = [canDoMove(role, s, 'ready') && { key: 'notDelivered', label: 'Not delivered (back to Ready)', icon: HiOutlineReply, onClick: () => onMove(booking, 'ready') }];
      break;
    case 'ready_for_pickup':
      primary = can(role, 'orders.handover') && { key: 'collected', label: 'Mark collected', icon: HiOutlineCheckCircle, tone: 'success', onClick: () => onMove(booking, 'collected') };
      secondary = [A.notify, A.call];
      moves = [canDoMove(role, s, 'ready') && { key: 'deliverInstead', label: 'Deliver instead (back to Ready)', icon: HiOutlineReply, onClick: () => onMove(booking, 'ready') }];
      break;
    case 'delivered':
    case 'collected':
      primary = { ...A.details, short: 'Details', tone: 'outline' };
      secondary = [A.bill];
      break;
    default: // cancelled, or a status this panel doesn't know
      primary = { ...A.details, short: 'Details', tone: 'outline' };
      secondary = [A.history && { ...A.history, short: 'History' }];
  }
  if (!primary) primary = { ...A.details, short: 'Details', tone: 'outline' };
  const second = [...secondary, A.details && { ...A.details, short: 'Details' }, A.bill].find(a => a && a.key !== primary.key) || null;

  const used = new Set([primary.key, second?.key]);
  const more = [
    A.details, A.history, ...moves, A.approve, A.receive, A.billItems, A.bill, A.assign, A.schedule, A.call,
    A.notify && { ...A.notify, label: A.notify.menuLabel }, A.correct,
  ].filter(a => a && !used.has(a.key) && (used.add(a.key) || true));
  if (A.cancel) more.push({ key: 'divider', divider: true }, A.cancel);
  return { primary, secondary: second, more };
}

const TONES = {
  primary: 'bg-primary hover:bg-primary-dark text-white border-transparent',
  success: 'bg-green-600 hover:bg-green-700 text-white border-transparent',
  outline: 'bg-white hover:bg-gray-50 text-gray-700 border-gray-200',
};

/** A card button: a link (to / href) or an action */
export function ActionButton({ action, tone, busy, className = '' }) {
  const look = `flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition-colors min-w-0 disabled:opacity-50 ${TONES[tone || action.tone || 'primary']} ${className}`;
  const text = action.short || action.label;
  const title = text !== action.label ? action.label : undefined;
  const body = <>{action.icon && <action.icon className="w-4 h-4 flex-shrink-0" />}<span className="truncate">{text}</span></>;
  if (action.to) return <Link to={action.to} title={title} aria-label={title} className={look}>{body}</Link>;
  if (action.href) return <a href={action.href} title={title} aria-label={title} target={action.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className={look}>{body}</a>;
  return <button type="button" onClick={action.onClick} disabled={busy} title={title} aria-label={title} className={look}>{body}</button>;
}

export default function OrderCard({ booking, now, isAdmin, role, storeName, showStore, busy, onMove, onDialog, onDetails }) {
  const s = booking.status;
  const isStore = booking.orderType === 'offline';
  const isBulk = booking.bookingType === 'bulk_pickup';
  const unbilled = isBulk && !(Number(booking.total) > 0);
  const pay = paymentBadge(booking);
  const pieces = pieceCount(booking);
  const summary = itemsSummary(booking);
  const place = placeOf(booking, showStore ? storeName : null);
  const name = booking.customerName?.trim() || (isStore ? 'Walk-in customer' : 'Customer');
  const ini = initials(booking.customerName);
  const { primary, secondary, more } = orderActions(booking, { isAdmin, role, storeName, onMove, onDialog, onDetails });
  const createdAt = booking.createdAt || booking.created_at;
  const fresh = isNewOrder(booking); // waiting for the store to accept it

  return (
    <article
      aria-label={`Order ${booking.orderNumber}`}
      aria-busy={busy || undefined}
      className={`flex flex-col bg-white rounded-xl border shadow-sm hover:shadow-md transition-shadow p-4 ${fresh ? 'border-yellow-300 ring-1 ring-yellow-200' : 'border-gray-200'} ${busy ? 'opacity-70' : ''}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${statusBadge(s)}`}>{statusLabel(s)}</span>
        <button type="button" onClick={() => onDetails(booking)} title="View details" className="font-mono text-sm font-bold text-secondary hover:underline truncate min-w-[4.5rem] flex-shrink-0 max-w-[50%]">
          {ltr(`#${booking.orderNumber}`)}
        </button>
        <span className="text-xs text-gray-400 whitespace-nowrap truncate min-w-0" title={createdAt ? new Date(createdAt).toLocaleString('en-IN') : ''}>{timeAgo(createdAt, now)}</span>
        <span className={`ml-auto flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${isStore ? 'bg-orange-50 text-orange-600' : 'bg-blue-50 text-blue-600'}`}>
          {isStore ? <HiOutlineOfficeBuilding className="w-3.5 h-3.5" /> : <HiOutlineDeviceMobile className="w-3.5 h-3.5" />}
          {isStore ? 'Offline' : 'Online'}
        </span>
      </div>

      <div className="flex items-start gap-3 mt-3">
        <span className={`w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 text-sm font-bold ${ini ? avatarTone(booking.customerName) : 'bg-gray-100 text-gray-400'}`} aria-hidden="true">
          {ini || <HiOutlineUser className="w-5 h-5" />}
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-800 truncate" title={name}>{name}</p>
          {booking.customerPhone && <p className="text-sm text-gray-600">{formatPhone(booking.customerPhone)}</p>}
          {place && (
            <p className="flex items-center gap-1 text-xs text-gray-500 mt-0.5 min-w-0" title={place}>
              <HiOutlineLocationMarker className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate">{place}</span>
            </p>
          )}
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-lg font-bold text-gray-800 leading-tight">{unbilled ? '—' : rupees(booking.total)}</p>
          <p className="text-xs text-gray-500">{unbilled ? 'Not billed yet' : `${pieces} item${pieces === 1 ? '' : 's'}`}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-3 px-3 py-2 bg-gray-50 rounded-lg text-sm text-gray-600 min-w-0" title={summary || undefined}>
        <HangerIcon className="w-4 h-4 flex-shrink-0 text-gray-400" />
        <span className="truncate">{own(summary) || (isBulk ? 'Items are counted at pickup' : 'No items yet')}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs">
        <span className={`px-2 py-0.5 rounded-full font-medium ${pay.className}`}>{pay.text}</span>
        {isBulk && <span className="px-2 py-0.5 rounded-full font-medium bg-teal-50 text-teal-700">Bulk pickup</span>}
        {booking.verificationStatus === 'discrepancy' && !['delivered', 'collected', 'cancelled'].includes(s) && (
          <Link to={`/receiving/${booking.id}`} className="px-2 py-0.5 rounded-full font-medium bg-amber-50 text-amber-700 hover:bg-amber-100">Count difference</Link>
        )}
        {booking.failedAttempts > 0 && (
          <button type="button" onClick={() => onDialog('history', booking)} className="px-2 py-0.5 rounded-full font-medium bg-red-50 text-red-600 hover:bg-red-100" title={booking.lastFailure?.reason || 'Open the history'}>
            {booking.failedAttempts} failed attempt{booking.failedAttempts === 1 ? '' : 's'}
          </button>
        )}
        {booking.driverId && booking.driver && !['delivered', 'collected', 'cancelled'].includes(s) && <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">Partner: {booking.driver.name}</span>}
        {s === 'pickup_scheduled' && !isStore && !booking.driverId && <span className="px-2 py-0.5 rounded-full font-medium bg-red-50 text-red-600">No pickup partner</span>}
        {booking.estimatedDeliveryDate && !['delivered', 'collected', 'cancelled'].includes(s) && <span className="text-gray-500">Due {formatDate(booking.estimatedDeliveryDate)}</span>}
      </div>
      {s === 'pending' && (
        <p className="mt-2 text-xs text-amber-700">Online payment not completed. Confirm with the customer before the pickup.</p>
      )}
      {unbilled && s === 'ready' && <p className="mt-2 text-xs text-amber-700">Bill the items before the clothes leave the store (More has the next steps).</p>}
      {unbilled && s === 'out_for_delivery' && <p className="mt-2 text-xs text-amber-700">Not billed yet: price the garments under Garments &amp; bill before marking it delivered.</p>}

      <div className="flex items-stretch gap-2 mt-auto pt-3">
        <ActionButton action={primary} busy={busy} className="flex-1" />
        {secondary && <ActionButton action={secondary} tone="outline" busy={busy} className="flex-none sm:min-w-[6.5rem]" />}
        <MenuButton items={more} iconOnly />
      </div>
    </article>
  );
}
