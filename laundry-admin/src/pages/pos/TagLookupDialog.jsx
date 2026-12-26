import { ltr, tServer, named } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TbTag } from 'react-icons/tb';
import api from '../../api/axios';
import { Dialog } from '../../components/OrderWorkflow';
import { errMsg, label } from '../../utils/billing';
import { statusBadge, statusLabel, timeLabel } from '../../utils/orderStatus';
import { dayWord, validDay } from '../orders/helpers';
import { FOCUS } from './billParts';

const ENTER_GAP_MS = 100; // an Enter this soon after another key comes from the scanner, not from a hand

/**
 * A garment tag scanned at the counter: what it is and which order it belongs to. bills: the store's waiting bills;
 * their tags may be printed already, but they aren't orders yet, so the server doesn't find them.
 * onScan(text): another tag was scanned while this one is shown.
 */
export default function TagLookupDialog({ tag, bills = [], onScan, onOpenHeld, onClose }) {
  const [found, setFound] = useState(null); // { garment, booking }
  const [error, setError] = useState('');
  const orderRef = useRef(null);
  useEffect(() => { if (found) orderRef.current?.focus(); }, [found]); // Enter opens the order

  // The Enter at the end of a scan must not press the button that has the focus: the next tag is looked up instead
  const scanned = useRef(null);
  scanned.current = onScan;
  useEffect(() => {
    let text = '';
    let last = performance.now();
    const onKey = (e) => {
      if (e.key === 'Shift') return;
      const quick = e.timeStamp - last < ENTER_GAP_MS;
      last = e.timeStamp;
      if (e.key === 'Enter') {
        if (quick) { e.preventDefault(); e.stopImmediatePropagation(); }
        if (quick && text.length >= 3) scanned.current?.(text);
        text = '';
      } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) text = quick ? text + e.key : e.key;
      else text = '';
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    let live = true;
    setFound(null);
    setError('');
    api.get(`/admin/garments/by-tag/${encodeURIComponent(tag)}`)
      .then((res) => { if (live) setFound(res.data); })
      .catch((err) => { if (live) setError(errMsg(err, 'The tag could not be looked up')); });
    return () => { live = false; };
  }, [tag]);

  const waiting = error ? bills.find(b => tag.toUpperCase().split('-').includes(String(b.orderNumber))) : null;
  const garment = found?.garment;
  const booking = found?.booking;
  const due = validDay(booking?.estimatedDeliveryDate);
  const rows = found ? [
    ['Order', ltr(`#${booking.orderNumber}`)],
    ['Customer', booking.customerName || 'Not given'],
    ['Store', booking.location?.name],
    ['Service', named(garment.serviceName)],
    ['Garment is', label(garment.status)],
    ['Due', due ? `${dayWord(due)}${booking.dueTime ? `, ${timeLabel(booking.dueTime)}` : ''}` : 'No due date'],
  ].filter(([, value]) => value) : [];

  return (
    <Dialog
      title="Garment tag"
      subtitle={tag.toUpperCase()}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className={`px-4 py-2 rounded-lg text-sm border border-slate-300 text-slate-700 hover:bg-slate-50 ${FOCUS}`}>Close</button>
          {waiting && <button type="button" autoFocus onClick={onOpenHeld} className={`px-4 py-2 rounded-lg text-sm font-semibold text-white bg-primary hover:bg-primary-dark ${FOCUS}`}>Show bills on hold</button>}
          {found && <Link ref={orderRef} to={`/billing/${booking.id}`} className={`px-4 py-2 rounded-lg text-sm font-semibold text-white bg-primary hover:bg-primary-dark ${FOCUS}`}>Open order</Link>}
        </>
      )}
    >
      {!found && !error && <p role="status" className="text-sm text-slate-600">Looking up the tag…</p>}
      {error && <p role="alert" className="text-sm text-slate-700">{waiting ? `This tag belongs to bill #${waiting.orderNumber}${waiting.customerName ? ` (${waiting.customerName})` : ''}, which is ${waiting.status === 'held' ? 'on hold' : 'open on another screen'}. It isn't an order yet.` : error}</p>}
      {found && (
        <>
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-xl bg-[#E2F7F2] text-primary-dark flex items-center justify-center flex-shrink-0"><TbTag className="w-6 h-6" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-secondary truncate">{named(garment.name)}</p>
              <p className="text-sm text-slate-600 truncate">{[tServer(garment.color), garment.size, garment.remarks].filter(Boolean).join(' · ') || 'No details noted'}</p>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 ${statusBadge(booking.status)}`}>{statusLabel(booking.status)}</span>
          </div>
          <dl className="text-sm divide-y divide-slate-100">
            {rows.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-4 py-1.5"><dt className="text-slate-600">{name}</dt><dd className="font-medium text-secondary text-right">{value}</dd></div>
            ))}
          </dl>
        </>
      )}
    </Dialog>
  );
}
