import { ltr } from '../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TbTrash } from 'react-icons/tb';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { Dialog } from '../../components/OrderWorkflow';
import { useAuth } from '../../hooks/useAuth';
import { errMsg } from '../../utils/billing';
import { timeAgo } from '../orders/helpers';
import { money, paise } from './billMath';
import { FOCUS, countOf } from './billParts';
import { HELD_CHANGED } from './useBill';

// Every bill being made is on the server. One that a colleague works on now isn't waiting for anybody.
const IDLE_MS = 5 * 60 * 1000;

/**
 * The store's bills that wait: on hold, or open on another screen. ownId: the bill on this screen (left out).
 * held / open count the ones that wait for somebody: on hold, left open by this user, or untouched for a while.
 * The list is read again on tab focus, when a bill was held, saved or deleted here, and with refresh().
 */
export function useHeldBills(storeId, ownId) {
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('loading'); // loading | ready | failed
  const latest = useRef(0);
  const { user } = useAuth();

  const refresh = useCallback(() => {
    const load = ++latest.current;
    return api.get('/admin/pos/drafts', { params: { locationId: storeId } })
      .then((res) => {
        if (load !== latest.current) return;
        setRows(Array.isArray(res.data) ? res.data : res.data?.drafts || []);
        setState('ready');
      })
      .catch(() => { if (load === latest.current) setState('failed'); }); // keeps the list it had
  }, [storeId]);

  useEffect(() => {
    refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener(HELD_CHANGED, refresh);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      latest.current += 1;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(HELD_CHANGED, refresh);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  const bills = useMemo(() => rows.filter(b => b.id !== ownId), [rows, ownId]);
  const held = bills.filter(b => b.status === 'held').length;
  const open = bills.filter(b => b.status === 'open' && (b.updatedBy?.id === user?.id || Date.now() - new Date(b.updatedAt) > IDLE_MS)).length;
  return { bills, held, open, state, refresh };
}

/** "2 bills on hold", "1 bill open on another screen", "2 bills on hold, 1 open on another screen" */
export const heldText = ({ held, open }) => {
  if (!open) return `${countOf(held, 'bill')} on hold`;
  if (!held) return `${countOf(open, 'bill')} open on another screen`;
  return `${countOf(held, 'bill')} on hold, ${open} open on another screen`;
};

const smallButton = (tone) => `h-9 px-3.5 rounded-lg text-sm font-semibold disabled:opacity-50 ${tone} ${FOCUS}`;
const TEAL = 'bg-primary text-white hover:bg-primary-dark';
const PLAIN = 'border border-slate-300 text-slate-700 hover:bg-slate-50';

/**
 * Bills on hold: resume one, or delete it. A bill open on another screen can be taken over, after a question.
 * onResume(bill, { takeOver }) → { ok } | { ok: false, code, message }. currentCount: garments on the bill on screen.
 */
export default function HeldBills({ list, currentCount, onResume, onClose }) {
  const [ask, setAsk] = useState(null); // { id, what: 'delete' | 'take', text? }
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const { bills, state, refresh } = list;

  useEffect(() => { refresh(); }, [refresh]);

  const resume = async (bill, takeOver) => {
    setBusyId(bill.id);
    setError('');
    const result = await onResume(bill, { takeOver });
    setBusyId(null);
    if (result?.ok) { onClose(); return; }
    // Someone opened it since the list was read
    if (result?.code === 'DRAFT_OPEN') { setAsk({ id: bill.id, what: 'take', text: result.message }); return; }
    setAsk(null);
    setError(result?.message || 'The bill could not be opened. Please try again.');
  };
  const remove = async (bill) => {
    setBusyId(bill.id);
    setError('');
    try {
      await api.delete(`/admin/pos/drafts/${bill.id}`);
      toast.success(`Bill #${bill.orderNumber} deleted`);
    } catch (err) {
      setError(errMsg(err, 'The bill could not be deleted'));
    } finally {
      setBusyId(null);
      setAsk(null);
      refresh();
    }
  };

  return (
    <Dialog title="Bills on hold" subtitle={currentCount > 0 ? 'The bill on screen goes on hold when you resume another one.' : undefined} onClose={onClose} wide>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      {state === 'loading' && !bills.length && <p role="status" className="text-sm text-slate-600">Loading…</p>}
      {state === 'failed' && (
        <p role="alert" className="text-sm text-slate-700">The list could not be loaded. <button type="button" onClick={refresh} className={`font-semibold text-primary-dark hover:underline rounded ${FOCUS}`}>Try again</button></p>
      )}
      {state === 'ready' && !bills.length && <p className="text-sm text-slate-600">No bills are waiting.</p>}
      <ul className="divide-y divide-slate-100 -my-2">
        {bills.map((b) => {
          const open = b.status === 'open';
          const who = b.updatedBy?.name;
          const asking = ask?.id === b.id ? ask : null;
          const printed = Number(b.printedCount) || 0;
          const busy = busyId === b.id;
          return (
            <li key={b.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-bold text-secondary truncate">{ltr(`#${b.orderNumber}`)} <span className="font-semibold">{b.customerName || 'No customer yet'}</span></p>
                  <p className="text-sm text-slate-700 tabular-nums">{countOf(b.garmentCount, 'garment')} · {money(paise(b.total))}{printed > 0 ? ` · ${printed >= b.garmentCount ? 'Tags printed' : `${printed} of ${b.garmentCount} tags printed`}` : ''}</p>
                  <p className={`text-xs ${open ? 'text-amber-800 font-semibold' : 'text-slate-600'}`}>
                    {open ? `Open at the counter${who ? ` · ${who}` : ''}` : `On hold${who ? ` by ${who}` : ''}`} · {timeAgo(open ? b.updatedAt : b.heldAt || b.updatedAt)}
                  </p>
                </div>
                {!asking && (
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={Boolean(busyId)} onClick={() => (open ? setAsk({ id: b.id, what: 'take' }) : resume(b, false))} className={smallButton(open ? PLAIN : TEAL)}>{busy ? 'Opening…' : open ? 'Take over' : 'Resume'}</button>
                    {!open && (
                      <button type="button" disabled={Boolean(busyId)} onClick={() => setAsk({ id: b.id, what: 'delete' })} aria-label={`Delete bill ${b.orderNumber}`} title="Delete" className={`w-9 h-9 flex items-center justify-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 ${FOCUS}`}>
                        <TbTrash className="w-5 h-5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              {asking && (
                <div role="group" aria-label="Confirm" className="mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm text-slate-700">
                  <p>
                    {asking.what === 'delete'
                      ? `Delete bill #${b.orderNumber}? This can't be undone.${printed > 0 ? ' Its tags are already printed: take them off the garments, they will not match any order.' : ''}`
                      : `${asking.text ? `${asking.text.replace(/\.$/, '')}. ` : ''}Take it over? The other screen can then no longer change, print or save it.`}
                  </p>
                  <div className="mt-2.5 flex justify-end gap-2">
                    <button type="button" autoFocus disabled={busy} onClick={() => setAsk(null)} className={smallButton(PLAIN)}>{asking.what === 'delete' ? 'Keep it' : 'Cancel'}</button>
                    {asking.what === 'delete'
                      ? <button type="button" disabled={busy} onClick={() => remove(b)} className={smallButton('bg-red-600 text-white hover:bg-red-700')}>{busy ? 'Deleting…' : 'Delete bill'}</button>
                      : <button type="button" disabled={busy} onClick={() => resume(b, true)} className={smallButton(TEAL)}>{busy ? 'Opening…' : 'Take over'}</button>}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
