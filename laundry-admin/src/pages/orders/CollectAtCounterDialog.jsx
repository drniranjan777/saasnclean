import { hasUpi } from '../../i18n';
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { TbCash, TbQrcode, TbCreditCard, TbCircleCheckFilled, TbAlertCircle, TbCircle } from 'react-icons/tb';
import api from '../../api/axios';
import { Dialog, Field, inputClass, SubmitButton, CancelButton } from '../../components/OrderWorkflow';
import { balanceDue, rupees } from '../../utils/orderStatus';
import { itemsSentence, newRequestKey } from './helpers';

const METHODS = [
  { value: 'cash', label: 'Cash', icon: TbCash },
  { value: 'upi', label: 'UPI', icon: TbQrcode },
  { value: 'card', label: 'Card', icon: TbCreditCard },
].filter(m => hasUpi || m.value !== 'upi');

/**
 * Hand an order over at the counter in one go (the board's "Collect ₹550" / "Hand over"):
 *   1. take the amount still due (POST /admin/bookings/:id/payments), when something is due
 *   2. mark it ready for pickup (PATCH /bookings/:id/status), when it is still just "ready"
 *   3. confirm who collected it (POST /admin/bookings/:id/collect)
 * Each step is saved on its own, so the dialog shows which one failed and "Try again" carries on from there (the
 * payment keeps one request id across retries, so it is never recorded twice).
 * onClose(changed): changed is true when a step was saved before the dialog was closed.
 */
export default function CollectAtCounterDialog({ booking, onClose, onDone }) {
  const [due, setDue] = useState(() => balanceDue(booking));
  const [status, setStatus] = useState(booking.status);
  const [collectedBy, setCollectedBy] = useState(booking.customerName?.trim() || '');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState({ pay: false, ready: false, collect: false });
  const [failed, setFailed] = useState(null); // { step, message }
  const requestId = useRef(newRequestKey());

  const needsPay = due > 0 && !done.pay;
  const steps = [
    (due > 0 || done.pay) && { key: 'pay', label: `Take ${rupees(due)} by ${METHODS.find(m => m.value === method)?.label || method}` },
    (status === 'ready' || done.ready) && { key: 'ready', label: 'Mark ready for pickup' },
    { key: 'collect', label: 'Mark collected' },
  ].filter(Boolean);

  const nameOk = collectedBy.trim().length >= 2 && collectedBy.trim().length <= 100;
  const refOk = !needsPay || method === 'cash' || reference.trim().length >= 4;

  /** The order as it is now (after a failed step: maybe someone else took the payment or handed it over) */
  const reload = async () => {
    try {
      const res = await api.get(`/bookings/${booking.id}`);
      const b = res.data || {};
      const nowDue = Number(b.payment?.balanceDue ?? balanceDue(b));
      if (Number.isFinite(nowDue)) {
        // A different amount due means a payment did land (or someone else took one): the next one is a new payment
        if (Math.abs(nowDue - due) >= 0.01) requestId.current = newRequestKey();
        setDue(Math.max(0, nowDue));
      }
      if (b.status) setStatus(b.status);
      return b;
    } catch {
      return null;
    }
  };

  const submit = async () => {
    if (busy || !nameOk || !refOk) return;
    setBusy(true);
    setFailed(null);
    const marks = { ...done };
    let step = 'pay';
    let message = '';
    try {
      if (due > 0 && !marks.pay) {
        step = 'pay';
        await api.post(`/admin/bookings/${booking.id}/payments`, {
          amount: due, method, reference: method === 'cash' ? undefined : reference.trim(), requestId: requestId.current,
        });
        marks.pay = true;
        setDone({ ...marks });
      }
      if (status === 'ready' && !marks.ready) {
        step = 'ready';
        await api.patch(`/bookings/${booking.id}/status`, { status: 'ready_for_pickup' });
        marks.ready = true;
        setDone({ ...marks });
      }
      if (!marks.collect) {
        step = 'collect';
        const res = await api.post(`/admin/bookings/${booking.id}/collect`, { collectedBy: collectedBy.trim() });
        message = res?.message || '';
        marks.collect = true;
        setDone({ ...marks });
      }
    } catch (err) {
      // See where the order is now: a step someone else already did counts as done, and the retry goes on from there
      const now = await reload();
      if (now?.status === 'collected') {
        toast.success(`#${booking.orderNumber} is already collected`);
        onDone();
        return;
      }
      if (step === 'ready' && now?.status === 'ready_for_pickup') {
        marks.ready = true;
        setDone({ ...marks });
      }
      // ...and one someone else undid (sent back to Ready) is done again first
      if (now?.status === 'ready' && marks.ready) {
        marks.ready = false;
        setDone({ ...marks });
      }
      setFailed({ step, message: err.message || 'Something went wrong' });
      setBusy(false);
      return;
    }
    // Every step is saved (outside the try: nothing after this can be mistaken for a failed step)
    toast.success(message || `#${booking.orderNumber} collected`);
    onDone();
  };

  // Not while saving (the steps carry on regardless). After a step was saved, closing tells the page the order
  // changed (onClose(true)) so the board shows it as it is now.
  const close = () => { if (!busy) onClose(done.pay || done.ready); };

  const items = itemsSentence(booking);
  return (
    <Dialog
      title={due > 0 && !done.pay ? `Collect ${rupees(due)} · Order #${booking.orderNumber}` : `Hand over · Order #${booking.orderNumber}`}
      subtitle="Payment, ready for pickup and collected are saved in one go."
      onClose={close}
      footer={(
        <>
          <CancelButton onClick={close} disabled={busy} />
          <SubmitButton busy={busy} disabled={!nameOk || !refOk} onClick={submit} tone="bg-primary hover:bg-primary-dark">
            {failed ? 'Try again' : due > 0 && !done.pay ? `Collect ${rupees(due)}` : 'Hand over'}
          </SubmitButton>
        </>
      )}
    >
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <div className="flex justify-between gap-3">
          <span className="font-semibold text-secondary truncate">{booking.customerName || 'Walk-in customer'}</span>
          <span className="text-slate-500 whitespace-nowrap">{booking.customerPhone || ''}</span>
        </div>
        {items && <p className="text-slate-600 mt-0.5">{items}</p>}
        <div className="flex justify-between gap-3 mt-2 pt-2 border-t border-slate-200">
          <span className="text-slate-500">Order total {rupees(booking.total)}</span>
          <span className={`font-bold ${due > 0 && !done.pay ? 'text-orange-600' : 'text-green-700'}`}>{due > 0 && !done.pay ? `Due ${rupees(due)}` : 'Paid'}</span>
        </div>
      </div>

      <Field label="Collected by *" hint="The customer, or the person collecting for them.">
        <input className={inputClass} value={collectedBy} maxLength={100} onChange={(e) => setCollectedBy(e.target.value)} autoFocus disabled={busy} />
      </Field>

      {needsPay && (
        <div>
          <span className="block text-xs font-medium text-gray-600 mb-1">Paid by *</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
            {METHODS.map(m => {
              const on = method === m.value;
              return (
                <button key={m.value} type="button" role="radio" aria-checked={on} onClick={() => setMethod(m.value)} disabled={busy}
                  className={`flex items-center justify-center gap-1.5 h-10 rounded-lg border text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${on ? 'border-secondary bg-secondary text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                  <m.icon className="w-[18px] h-[18px]" aria-hidden="true" />{m.label}
                </button>
              );
            })}
          </div>
          {method !== 'cash' && (
            <div className="mt-3">
              <Field label={`${method === 'upi' ? 'UPI' : 'Card'} reference *`} hint="At least 4 characters, e.g. the last digits of the transaction ID.">
                <input className={inputClass} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} disabled={busy} />
              </Field>
            </div>
          )}
        </div>
      )}

      {/* The steps, with what is done and what failed */}
      <ol className="space-y-1.5 text-sm" aria-label="Steps">
        {steps.map(st => {
          const ok = done[st.key];
          const bad = failed?.step === st.key;
          const Icon = ok ? TbCircleCheckFilled : bad ? TbAlertCircle : TbCircle;
          return (
            <li key={st.key} className={`flex items-start gap-2 ${ok ? 'text-green-700' : bad ? 'text-red-600' : 'text-slate-500'}`}>
              <Icon className="w-[18px] h-[18px] mt-px flex-shrink-0" aria-hidden="true" />
              <span>
                {st.label}{ok ? ' · done' : ''}
                {bad && <span className="block text-xs">{failed.message}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}
