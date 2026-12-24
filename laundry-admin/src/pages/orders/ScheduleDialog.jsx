import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { Dialog, Field, inputClass, SubmitButton, CancelButton } from '../../components/OrderWorkflow';
import { timeLabel } from '../../utils/orderStatus';
import { istDay, validDay, dayWord } from './helpers';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PICKUP_STATUSES = ['pending', 'confirmed', 'pickup_scheduled'];
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay(); // same rule as the server's slots

/** May this slot be used at this store on this day? (active, runs that weekday, offered at the store) */
const slotFits = (slot, locationId, day) => {
  if (!slot.isActive) return false;
  if (day && Array.isArray(slot.days) && !slot.days.map(Number).includes(weekdayOf(day))) return false;
  const own = (slot.locations || []).find(l => l.locationId === locationId);
  if (own) return Number(own.maxBookings) > 0; // the store's own capacity (0 = closed there)
  return slot.allLocations !== false;
};

/**
 * Change an order's dates (the board card's pencil): the pickup date and slot (app orders not picked up yet) and
 * the due date with an optional time. Saved with PATCH /admin/bookings/:id/schedule; the change is recorded in the
 * order history. Staff may book a full slot (no capacity check); only active slots offered at the store are listed.
 */
export default function ScheduleDialog({ booking, onClose, onDone }) {
  const today = istDay();
  const canPickup = booking.orderType !== 'offline' && PICKUP_STATUSES.includes(booking.status);
  const was = {
    pickupDate: validDay(booking.pickupDate) || '',
    timeSlotId: booking.timeSlotId || '',
    dueDate: validDay(booking.estimatedDeliveryDate || booking.estimated_delivery_date) || '',
    dueTime: TIME.test(String(booking.dueTime || booking.due_time || '').slice(0, 5)) ? String(booking.dueTime || booking.due_time).slice(0, 5) : '',
  };
  const [pickupDate, setPickupDate] = useState(was.pickupDate);
  const [timeSlotId, setTimeSlotId] = useState(was.timeSlotId);
  const [dueDate, setDueDate] = useState(was.dueDate);
  const [dueTime, setDueTime] = useState(was.dueTime);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Time slots (only needed when the pickup can change)
  const [slots, setSlots] = useState(null);
  const [slotsError, setSlotsError] = useState('');
  useEffect(() => {
    if (!canPickup) return undefined;
    let live = true;
    api.get('/admin/pickup/slots')
      .then((res) => { if (live) setSlots(Array.isArray(res.data) ? res.data : []); })
      .catch((err) => { if (live) { setSlots([]); setSlotsError(err.message || 'Could not load the time slots'); } });
    return () => { live = false; };
  }, [canPickup]);

  const slotChoices = useMemo(() => {
    const list = (slots || []).filter(s => slotFits(s, booking.locationId, pickupDate) || s.id === timeSlotId);
    // The order's own slot stays listed even when it no longer fits (so the form never silently changes it)
    if (timeSlotId && !list.some(s => s.id === timeSlotId) && booking.timeSlot) {
      list.unshift({ id: timeSlotId, label: booking.timeSlot.label, startTime: booking.timeSlot.startTime, current: true });
    }
    return list;
  }, [slots, booking.locationId, booking.timeSlot, pickupDate, timeSlotId]);
  const chosenSlot = slotChoices.find(s => s.id === timeSlotId);
  const slotOff = Boolean(slots && chosenSlot && !chosenSlot.current && !slotFits(chosenSlot, booking.locationId, pickupDate));

  // Due on or after the day the order was placed and its pickup day
  const created = booking.createdAt || booking.created_at;
  const createdDay = created ? istDay(created) : '';
  const minDue = [createdDay, canPickup ? pickupDate : was.pickupDate].filter(Boolean).sort().pop() || '';

  const changed = {
    pickupDate: canPickup && pickupDate !== was.pickupDate,
    timeSlotId: canPickup && timeSlotId !== was.timeSlotId,
    dueDate: dueDate !== was.dueDate,
    dueTime: dueTime !== was.dueTime,
  };
  const anyChange = Object.values(changed).some(Boolean);
  const problem = (() => {
    if (changed.pickupDate && (!validDay(pickupDate) || pickupDate < today)) return 'The pickup date must be today or later.';
    if (changed.timeSlotId && !timeSlotId) return 'Choose a pickup slot.';
    if (changed.dueDate && !validDay(dueDate)) return 'Choose a due date.';
    if ((changed.dueDate || changed.pickupDate) && dueDate && minDue && dueDate < minDue) {
      return `The due date can't be before ${minDue === createdDay ? 'the day the order was placed' : 'the pickup date'} (${dayWord(minDue, today)}).`;
    }
    if (dueTime && !TIME.test(dueTime)) return 'The due time must be like 16:30.';
    if (dueTime && !dueDate) return 'Set a due date for the time.';
    return '';
  })();

  const save = async () => {
    if (busy || !anyChange || problem) return;
    setBusy(true);
    setError('');
    const body = {};
    if (changed.pickupDate) body.pickupDate = pickupDate;
    if (changed.timeSlotId) body.timeSlotId = timeSlotId;
    if (changed.dueDate && dueDate) body.dueDate = dueDate;
    if (changed.dueTime) body.dueTime = dueTime || null;
    if (note.trim()) body.note = note.trim();
    try {
      const res = await api.patch(`/admin/bookings/${booking.id}/schedule`, body);
      toast.success(res.message || `Dates of #${booking.orderNumber} updated`);
      onDone(res.data);
    } catch (err) {
      setError(err.message || 'Could not change the dates');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Edit dates · Order #${booking.orderNumber}`}
      subtitle="Recorded in the order history."
      onClose={onClose}
      footer={<><CancelButton onClick={onClose} /><SubmitButton busy={busy} disabled={!anyChange || Boolean(problem)} onClick={save} tone="bg-primary hover:bg-primary-dark">Save dates</SubmitButton></>}
    >
      {canPickup && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-secondary mb-2">Pickup</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Pickup date">
              <input type="date" className={inputClass} value={pickupDate} min={today} onChange={(e) => setPickupDate(e.target.value)} />
            </Field>
            <Field label="Slot">
              <select className={inputClass} value={timeSlotId} onChange={(e) => setTimeSlotId(e.target.value)} disabled={slots === null && !timeSlotId}>
                <option value="" disabled>{slots === null ? 'Loading slots…' : 'Choose a slot'}</option>
                {slotChoices.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.label || [timeLabel(s.startTime), timeLabel(s.endTime)].filter(Boolean).join(' – ')}{s.current ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {slotsError && <p className="text-xs text-red-600">{slotsError}</p>}
          {slots && !slotsError && slotChoices.length === 0 && <p className="text-xs text-amber-700">No slot runs at this store on that day.</p>}
          {slotOff && <p className="text-xs text-amber-700">This slot isn't offered at this store on that day. Choose another slot or keep it on purpose.</p>}
        </fieldset>
      )}

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-secondary mb-2">{booking.orderType === 'offline' ? 'Due for collection' : 'Due back to the customer'}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Due date">
            <input type="date" className={inputClass} value={dueDate} min={minDue || undefined} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Time (optional)">
            <div className="flex gap-2">
              <input type="time" step={60} className={inputClass} value={dueTime} onChange={(e) => setDueTime(e.target.value.slice(0, 5))} />
              {dueTime && <button type="button" onClick={() => setDueTime('')} className="px-2.5 rounded-lg border text-xs text-slate-600 hover:bg-slate-50">Clear</button>}
            </div>
          </Field>
        </div>
      </fieldset>

      <Field label="Note (optional)" hint="Why the dates changed, e.g. Customer asked for Saturday.">
        <textarea className={inputClass} rows={2} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {problem && anyChange && <p className="text-sm text-amber-700">{problem}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </Dialog>
  );
}
