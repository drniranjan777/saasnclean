import { ltr, own } from '../../i18n';
import { Link } from 'react-router-dom';
import {
  TbDeviceMobile, TbBuildingStore, TbMapPin, TbCalendar, TbPencil, TbCheck, TbCircleCheckFilled, TbAlertCircle,
  TbArrowBackUp, TbReceipt, TbUser, TbClockPause, TbSquare, TbSquareCheckFilled, TbTruckDelivery,
} from 'react-icons/tb';
import ServiceArt from '../../components/serviceArt';
import { boardStatus, paymentPill, balanceDue, rupees } from '../../utils/orderStatus';
import { can } from '../../utils/roles';
import {
  PROCESS_STEPS, avatarTone, areaOf, canDoMove, dateLine, handoverLine, initials, isNewOrder, isUnbilled, itemsSentence, serviceTitle, waitingDays,
} from './helpers';

/**
 * The one main step a board card offers for an order, or null when this role has no step for it (the card then
 * shows only Details). Keys match orderActions() so the details popup can list both without repeats.
 * - New app order → Accept order (one tap; when its online payment isn't done, a dialog says so first)
 * - Accepted → Assign pickup boy → Out for pickup → Mark picked up (servers without "out for pickup" skip that step)
 * - Picked up → Receive clothes: the count at the store, which moves it to In progress
 * - Store order not started → Start cleaning
 * - Being cleaned → Mark ready (an unbilled bulk pickup is billed first)
 * - Ready at the store → Collect ₹X (or Hand over when paid): payment, ready for pickup and collected in one go
 * - Ready app order → Send for delivery; out for delivery → Mark delivered
 */
export function boardAction(booking, { role, onMove, onPickupStart, onDialog }) {
  const s = booking.status;
  const offline = booking.orderType === 'offline';
  // Only where the server bills a bulk pickup (PUT /admin/bookings/:id/bill: picked up, in process or ready); once it
  // is ready for pickup the card goes on to Collect / Hand over
  const billFirst = isUnbilled(booking) && can(role, 'billing') && ['picked_up', 'in_process', 'ready'].includes(s)
    && { key: 'billItems', label: 'Bill items', onClick: () => onDialog('bill', booking) };
  const move = (key, to, label) => (canDoMove(role, s, to) ? { key, label, onClick: () => onMove(booking, to) } : null);

  if (isNewOrder(booking)) {
    if (!can(role, 'orders.accept')) return null;
    return s !== 'pending' || booking.driverId
      ? move('acceptMove', 'pickup_scheduled', 'Accept order')
      : { key: 'assign', label: 'Accept order', onClick: () => onDialog('assign', booking) };
  }
  if (s === 'pickup_scheduled') {
    if (!can(role, 'orders.accept')) return null;
    if (!offline && !booking.driverId) return { key: 'assign', label: 'Assign pickup boy', onClick: () => onDialog('assign', booking) };
    if (!offline && !booking.pickupStartedAt && 'pickupStartedAt' in booking) {
      return { key: 'pickupStart', label: 'Out for pickup', onClick: () => onPickupStart(booking) };
    }
    return move('pickedUp', 'picked_up', 'Mark picked up');
  }
  if (s === 'picked_up' && !offline && !booking.verificationStatus && can(role, 'receiving')) {
    return { key: 'receive', label: 'Receive clothes', to: `/receiving/${booking.id}`, state: { from: 'board' } };
  }
  if (s === 'picked_up' || (s === 'confirmed' && offline)) return move('start', 'in_process', 'Start cleaning');
  if (s === 'in_process') return billFirst || move('ready', 'ready', 'Mark ready');
  if ((s === 'ready' && offline) || s === 'ready_for_pickup') {
    if (!can(role, 'orders.handover')) return null;
    if (billFirst) return billFirst;
    const due = balanceDue(booking);
    return { key: 'collectCounter', label: due > 0 ? `Collect ${rupees(due)}` : 'Hand over', onClick: () => onDialog('collectCounter', booking) };
  }
  if (s === 'ready') return billFirst || move('outForDelivery', 'out_for_delivery', 'Send for delivery');
  if (s === 'out_for_delivery') {
    return can(role, 'orders.handover') ? { key: 'delivered', label: 'Mark delivered', onClick: () => onMove(booking, 'delivered') } : null;
  }
  return null;
}

/** The move a card can make together with others (Accept order, Mark ready), or '' when it needs its own step */
export const bulkMoveOf = (booking, role) => ({ acceptMove: 'pickup_scheduled', ready: 'ready' })[boardAction(booking, { role })?.key] || '';

const PAY_ICONS = { paid: TbCircleCheckFilled, unpaid: TbAlertCircle, part: TbAlertCircle, refunded: TbArrowBackUp, not_billed: TbReceipt };
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2';

/** The card's main step: a button, or a link when the step has a page of its own (Receive clothes) */
function MainStep({ action, busy }) {
  const Tag = action.to ? Link : 'button';
  const props = action.to ? { to: action.to, state: action.state } : { type: 'button', onClick: action.onClick, disabled: busy };
  return (
    <Tag {...props} className={`flex-1 [@container_(min-width:17rem)]:flex-[1.7] min-w-0 min-h-9 px-2.5 py-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-[13px] leading-tight font-bold shadow-sm disabled:opacity-60 motion-safe:transition-colors ${FOCUS}`}>
      <TbCheck className="w-4 h-4 flex-shrink-0" strokeWidth={2.6} aria-hidden="true" />
      <span className="min-w-0 text-center break-words">{busy ? 'Saving…' : action.label}</span>
    </Tag>
  );
}

/**
 * Received → Cleaning → Ironing → Packing, one tap each, in any order (optional: Mark ready works from every step).
 * value: the order's processStage ('' before the first step; done: every garment is finished).
 */
function ProcessSteps({ value, busy, onStep, orderNumber }) {
  const at = value === 'done' ? PROCESS_STEPS.length : Math.max(0, PROCESS_STEPS.findIndex(s => s.key === value));
  return (
    <div role="group" aria-label={`Cleaning step of order ${orderNumber}`} className="grid grid-cols-4 gap-1 mt-2 pt-2 border-t border-slate-100">
      {PROCESS_STEPS.map((step, i) => (
        <button key={step.key} type="button" disabled={busy} aria-pressed={i === at} onClick={() => { if (i !== at || !value) onStep(step); }}
          className={`min-w-0 min-h-9 px-0.5 pt-1.5 flex flex-col gap-1 rounded-md text-[11px] font-semibold text-center hover:bg-slate-50 disabled:opacity-60 ${FOCUS} ${i === at ? 'text-blue-700' : i < at ? 'text-slate-600' : 'text-slate-500'}`}>
          <span className={`h-1.5 w-full rounded-full ${i === at ? 'bg-blue-600' : i < at ? 'bg-blue-300' : 'bg-slate-200'}`} aria-hidden="true" />
          <span className="truncate">{step.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * An order on the Orders board (matches the design): number, Online/Offline and status; the customer and area;
 * the service with its picture and the items; the pickup / due / collection / delivery date with an edit pencil;
 * the amount and payment; Details plus the one main step for this role. An order being cleaned also has its cleaning
 * steps (onStep; left out for servers without them), a finished one says when and to whom it was handed over.
 * selecting: the page is choosing orders for a bulk update; the card's buttons become one "Select" (canSelect).
 *
 * Small on purpose: four stand in a row on a laptop. The card sizes itself to its place, never to its text, and is a
 * container: from 17rem inside it has the design's layout; narrower (small laptops and phones) Online/Offline shows
 * only its icon and the Details button only takes the room its word needs, so the order number and the main step's label are never cut. (The
 * [@container_…] classes are written out in full so Tailwind finds them.)
 */
export default function BoardCard({ booking, now, role, storeName, showStore, busy, onMove, onPickupStart, onStep, onDialog, onDetails, selecting = false, canSelect = false, selected = false, onSelect }) {
  const s = booking.status;
  const offline = booking.orderType === 'offline';
  const pill = boardStatus(booking);
  const pay = paymentPill(booking);
  const PayIcon = PAY_ICONS[pay.key] || TbAlertCircle;
  const ini = initials(booking.customerName);
  const name = booking.customerName?.trim() || (offline ? 'Walk-in customer' : 'Customer');
  const store = storeName || booking.location?.name || '';
  const area = areaOf(booking, store);
  const title = serviceTitle(booking);
  const items = itemsSentence(booking);
  const unbilled = isUnbilled(booking);
  const itemsText = own(items) || (booking.bookingType === 'bulk_pickup' ? 'Items counted at pickup' : 'No items yet');
  const date = dateLine(booking, now);
  const handover = handoverLine(booking);
  const waited = waitingDays(booking, now);
  const canSchedule = can(role, 'orders.schedule');
  const action = boardAction(booking, { role, onMove, onPickupStart, onDialog });
  const failed = Number(booking.failedAttempts) || 0;
  const countDiff = booking.verificationStatus === 'discrepancy';

  return (
    <article
      aria-label={`Order ${booking.orderNumber}, ${name}`}
      aria-busy={busy || undefined}
      className={`min-w-0 [container-type:inline-size] flex flex-col bg-white rounded-xl border shadow-sm p-3 motion-safe:transition-shadow hover:shadow-md ${selected ? 'border-primary ring-2 ring-primary/40' : 'border-slate-200'} ${busy || (selecting && !canSelect) ? 'opacity-60' : ''}`}
    >
      {/* Number · Online/Offline · status. The number is never cut: when the row is too narrow the status pill moves
          to a line of its own (and a number wider than the whole card wraps rather than overflowing) */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
        <button type="button" onClick={() => onDetails(booking)} title="Order details"
          className={`text-[15px] font-bold text-secondary text-left hover:underline rounded [overflow-wrap:anywhere] ${FOCUS}`}>
          {ltr(`#${booking.orderNumber}`)}
        </button>
        <span className="h-4 w-px bg-slate-200 flex-shrink-0" aria-hidden="true" />
        {/* Narrow cards: the icon only (the word stays for screen readers and in the tooltip) */}
        <span className="relative flex items-center gap-1 text-[13px] text-slate-600 whitespace-nowrap" title={offline ? 'Offline' : 'Online'}>
          {offline ? <TbBuildingStore className="w-4 h-4 text-slate-500" aria-hidden="true" /> : <TbDeviceMobile className="w-4 h-4 text-slate-500" aria-hidden="true" />}
          <span className="sr-only [@container_(min-width:17rem)]:not-sr-only">{offline ? 'Offline' : 'Online'}</span>
        </span>
        <span className={`ml-auto inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${pill.className}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} aria-hidden="true" />{pill.label}
        </span>
      </div>

      {/* Customer and where */}
      <div className="flex items-center gap-2.5 mt-2 min-w-0">
        <span className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-[13px] font-bold ${ini ? avatarTone(booking.customerName) : 'bg-slate-100 text-slate-400'}`} aria-hidden="true">
          {ini || <TbUser className="w-5 h-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-secondary leading-snug truncate" title={name}>{name}</p>
          {(area || (showStore && store)) && (
            <p className="flex items-center gap-1 text-xs text-slate-500 min-w-0">
              {area && <><TbMapPin className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" /><span className="truncate" title={area}>{area}</span></>}
              {/* All stores: say which store the order is at (offline orders already show their store) */}
              {showStore && store && store !== area && (
                <span className="flex items-center gap-1 min-w-0">
                  {area && <span aria-hidden="true">·</span>}
                  <TbBuildingStore className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" /><span className="truncate" title={`Store: ${store}`}>{store}</span>
                </span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* Service and items */}
      <div className="flex items-center gap-2.5 mt-2 pt-2 border-t border-slate-100 min-w-0">
        <ServiceArt services={booking.services} bookingType={booking.bookingType} className="w-12 h-10 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          {title && <p className="text-sm font-bold text-secondary leading-snug truncate" title={title}>{title}</p>}
          <p className={`text-[13px] leading-snug line-clamp-2 ${items ? 'text-slate-600' : 'text-slate-400'}`} title={items || undefined}>{itemsText}</p>
        </div>
      </div>

      {/* Pickup / due / collection / delivery */}
      {date && (
        <div className="flex items-center gap-2 mt-2 pt-1.5 border-t border-slate-100 min-w-0">
          <TbCalendar className={`w-[18px] h-[18px] flex-shrink-0 ${date.overdue ? 'text-red-500' : 'text-primary'}`} aria-hidden="true" />
          {/* relative: the screen-reader "(overdue)" stays inside this clipped line instead of widening the page */}
          <p className={`relative flex-1 min-w-0 text-[13px] truncate ${date.missing ? 'text-slate-400' : date.overdue ? 'text-red-600 font-medium' : 'text-slate-700'}`}>
            {date.lead && <><span className={`font-bold mr-1 ${date.overdue ? '' : 'text-secondary'}`}>{date.lead}</span>{' '}</>}
            {date.text}
            {date.overdue && <span className="sr-only"> (overdue)</span>}
          </p>
          {canSchedule && (
            <button type="button" onClick={() => onDialog('schedule', booking)} aria-label={`Edit dates of order ${booking.orderNumber}`} title="Edit dates"
              className={`p-1 -mr-0.5 rounded-lg text-slate-500 hover:text-secondary hover:bg-slate-100 ${FOCUS}`}>
              <TbPencil className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Who collects it */}
      {s === 'pickup_scheduled' && booking.driver?.name && (
        <p className="flex items-center gap-2 mt-1.5 text-[13px] text-slate-700 min-w-0">
          <TbTruckDelivery className="w-[18px] h-[18px] flex-shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">Pickup boy: <span className="font-semibold">{booking.driver.name}</span></span>
        </p>
      )}

      {/* Handed over: when, and to whom */}
      {handover && (
        <div className="flex items-start gap-2 mt-2 pt-1.5 border-t border-slate-100 min-w-0">
          <TbCircleCheckFilled className="w-[18px] h-[18px] flex-shrink-0 text-green-600" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="text-slate-700"><span className="font-bold text-secondary mr-1">{handover.lead}</span>{' '}{handover.text}</p>
            {handover.by && <p className="text-xs text-slate-500 truncate">{booking.status === 'delivered' ? 'Received by' : 'Collected by'}: {handover.by}</p>}
          </div>
        </div>
      )}

      {s === 'in_process' && onStep && can(role, 'orders.process') && !selecting && (
        <ProcessSteps value={booking.processStage || ''} busy={busy} orderNumber={booking.orderNumber} onStep={(step) => onStep(booking, step)} />
      )}

      {/* Amount and payment. flex-wrap: a large amount next to the no-wrap pill could push past a phone card's edge,
          so the pill drops to its own line instead */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mt-1.5 pt-2 border-t border-slate-100">
        <p className="text-lg font-bold text-secondary leading-none tabular-nums">{unbilled ? '—' : rupees(booking.total)}</p>
        <span className={`inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${pay.className}`}>
          <PayIcon className="w-4 h-4" aria-hidden="true" />{pay.text}
        </span>
      </div>

      {/* Only when something needs a look: a long wait at the store, a count difference or failed attempts */}
      {(countDiff || failed > 0 || waited >= 2) && !['delivered', 'collected', 'cancelled'].includes(s) && (
        <div className="flex flex-wrap gap-1.5 mt-2 text-xs">
          {waited >= 2 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-700">
              <TbClockPause className="w-3.5 h-3.5" aria-hidden="true" />Waiting {waited} days
            </span>
          )}
          {countDiff && (can(role, 'receiving')
            ? <Link to={`/receiving/${booking.id}`} className={`px-2 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-700 hover:bg-amber-100 ${FOCUS}`}>Count difference</Link>
            : <span className="px-2 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-700">Count difference</span>)}
          {failed > 0 && (
            <button type="button" onClick={() => onDialog('history', booking)} title={booking.lastFailure?.reason || 'Open the order history'}
              className={`px-2 py-0.5 rounded-full font-semibold bg-red-50 text-red-600 hover:bg-red-100 ${FOCUS}`}>
              {failed} failed attempt{failed === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}

      {/* Details + the main step. Wide cards: the design's 1 : 1.7. Narrow cards: Details as wide as its word, the
          main step all the rest. Its label is never cut: in the rare case it still doesn't
          fit (a very narrow phone) it goes onto two centred lines */}
      {selecting && canSelect ? (
        <div className="mt-auto pt-2.5">
          <button type="button" aria-pressed={selected} disabled={busy} onClick={() => onSelect(booking.id)}
            className={`w-full min-h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border text-[13px] font-bold ${FOCUS} ${selected ? 'border-primary bg-primary/10 text-primary-dark' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
            {selected ? <TbSquareCheckFilled className="w-5 h-5" aria-hidden="true" /> : <TbSquare className="w-5 h-5" aria-hidden="true" />}
            {selected ? 'Selected' : 'Select'}
          </button>
        </div>
      ) : (
      <div className="flex items-stretch gap-2 mt-auto pt-2.5">
        <button type="button" onClick={() => onDetails(booking)}
          className={`${action && !selecting ? 'flex-none [@container_(min-width:17rem)]:flex-1' : 'w-full'} min-w-0 min-h-9 px-3 rounded-lg border border-secondary text-secondary text-[13px] font-bold bg-white hover:bg-secondary/5 motion-safe:transition-colors ${FOCUS}`}>
          Details
        </button>
        {action && !selecting && <MainStep action={action} busy={busy} />}
      </div>
      )}
    </article>
  );
}
