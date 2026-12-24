import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { useNewOrders } from '../../context/NewOrdersContext';
import { ConfirmDeliveredDialog, ReasonDialog, CorrectionDialog, OrderHistoryModal } from '../../components/OrderWorkflow';
import BillPickupDialog from '../../components/BillPickupDialog';
import { statusLabel, needsReason } from '../../utils/orderStatus';
import { can } from '../../utils/roles';
import OrderDetailsModal from './OrderDetailsModal';
import AssignPartnerDialog from './AssignPartnerDialog';
import CollectAtCounterDialog from './CollectAtCounterDialog';
import ScheduleDialog from './ScheduleDialog';

const UNDO_MS = 8000; // how long the message with its Undo button stays
// What the "done" message calls a step (the card's own words where they differ from the status name)
const moveLabel = (to) => ({ pickup_scheduled: 'Order accepted', out_for_pickup: 'Out for pickup' })[to] || statusLabel(to);
const BULK_AT_ONCE = 4; // orders saved at the same time in a bulk update

/**
 * What the Orders board and the History list share: the order popup, the step dialogs, status moves (one at a time
 * per order), the store's delivery partners (only for roles that may see them) and answering a new-order ring when an
 * order, or a step for it, is opened.
 * refreshRef: a ref to the page's "load again" function, called as refresh(changed) after anything changes.
 */
export function useOrderWorkflow({ role, refreshRef }) {
  const newOrders = useNewOrders();
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind, booking, to? }
  const busyRef = useRef(new Set()); // orders whose status is being saved
  const [busyIds, setBusyIds] = useState(() => new Set());
  const refresh = useCallback((changed) => refreshRef.current?.(changed), [refreshRef]);

  // ---- Delivery partners (Workshop Staff can't list them: the API refuses, so don't ask) ----
  const seesPartners = can(role, 'partners.view');
  const [drivers, setDrivers] = useState([]);
  const [driversState, setDriversState] = useState(seesPartners ? 'loading' : 'ok'); // loading | ok | error
  const driversSeq = useRef(0);
  const loadDrivers = useCallback(() => {
    if (!seesPartners) return Promise.resolve();
    const n = ++driversSeq.current;
    setDriversState(s => (s === 'ok' ? s : 'loading'));
    return api.get('/admin/delivery-boys')
      .then((res) => { if (n === driversSeq.current) { setDrivers((res.data || []).filter(d => d.isActive)); setDriversState('ok'); } })
      .catch(() => { if (n === driversSeq.current) setDriversState(s => (s === 'ok' ? s : 'error')); });
  }, [seesPartners]);
  useEffect(() => { loadDrivers(); }, [loadDrivers]);
  const driversStateRef = useRef(driversState);
  driversStateRef.current = driversState;
  /** Try the partner list again if it failed (the page's refresh calls this) */
  const retryDrivers = useCallback(() => (driversStateRef.current === 'error' ? loadDrivers() : null), [loadDrivers]);

  // ---- Opening an order, or a step for it, answers a new-order ring for it (also when it starts ringing later) ----
  const newOrdersRef = useRef(newOrders);
  newOrdersRef.current = newOrders;
  const actedOn = selected?.id || dialog?.booking?.id;
  const ringingNow = !!newOrders.ringing;
  useEffect(() => {
    if (actedOn && ringingNow) newOrdersRef.current.silence?.([actedOn]);
  }, [actedOn, ringingNow]);

  // ---- The popup shows the order as it is now after a step made from it ----
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const reloadSelected = useCallback(async (id) => {
    if (!id || selectedRef.current?.id !== id) return;
    try {
      const res = await api.get(`/bookings/${id}`);
      if (selectedRef.current?.id === id && res.data) setSelected(res.data);
    } catch {
      if (selectedRef.current?.id === id) setSelected(null);
    }
  }, []);

  const onDialog = useCallback((kind, booking, to) => setDialog({ kind, booking, to }), []);
  const onDetails = useCallback((booking) => setSelected(booking), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  /** A final step (delivered, collected, cancelled, corrected): close the dialog and the popup */
  const afterDialog = useCallback(() => { setDialog(null); setSelected(null); refresh(true); }, [refresh]);
  /** A step that leaves the order open (partner, bill, dates): close the dialog, keep the popup up to date */
  const afterStep = useCallback((booking) => { setDialog(null); reloadSelected(booking?.id); refresh(true); }, [refresh, reloadSelected]);

  // ---- One save at a time per order ----
  const setBusy = useCallback((ids, on) => {
    ids.forEach((id) => (on ? busyRef.current.add(id) : busyRef.current.delete(id)));
    setBusyIds(new Set(busyRef.current));
  }, []);

  /** Take back changes just made: [{ booking, eventId }] (the server refuses once an order has moved on) */
  const undo = useCallback(async (changes) => {
    const ids = changes.map(c => c.booking.id);
    setBusy(ids, true);
    const failed = [];
    for (const c of changes) {
      try { await api.post(`/admin/bookings/${c.booking.id}/undo`, { eventId: c.eventId }); } catch (err) { failed.push(err); }
    }
    if (failed.length) toast.error(failed[0].message || 'Could not undo this change');
    else toast.success('Change undone');
    await Promise.all([refresh(true), ...ids.map(reloadSelected)]);
    setBusy(ids, false);
  }, [refresh, reloadSelected, setBusy]);

  /** "Done" with an Undo button for a few seconds (older servers send no event to undo: just "Done") */
  const sayDone = useCallback((text, changes) => {
    const undoable = changes.filter(c => c.eventId);
    if (!undoable.length) { toast.success(text); return; }
    toast.success((t) => (
      <span className="flex items-center gap-3">
        <span>{text}</span>
        <button type="button" onClick={() => { toast.dismiss(t.id); undo(undoable); }}
          className="px-2.5 py-1 rounded-lg border border-slate-300 text-secondary text-sm font-bold hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
          Undo
        </button>
      </span>
    ), { duration: UNDO_MS });
  }, [undo]);

  /** The cleaning step of an order being cleaned */
  const onStep = useCallback(async (booking, step) => {
    if (busyRef.current.has(booking.id)) return;
    setBusy([booking.id], true);
    try {
      const res = await api.patch(`/admin/bookings/${booking.id}/process-step`, { step: step.key });
      sayDone(`#${booking.orderNumber} → ${step.label}`, [{ booking, eventId: res.data?.undoEventId }]);
      await refresh(true);
    } catch (err) {
      toast.error(err.message || 'Could not update the order');
      refresh();
    } finally {
      setBusy([booking.id], false);
    }
  }, [refresh, sayDone, setBusy]);

  /** The pickup boy left to collect an accepted order */
  const onPickupStart = useCallback(async (booking) => {
    if (busyRef.current.has(booking.id)) return;
    setBusy([booking.id], true);
    try {
      const res = await api.post(`/admin/bookings/${booking.id}/start-pickup`);
      sayDone(`#${booking.orderNumber} → ${moveLabel('out_for_pickup')}`, [{ booking, eventId: res.data?.undoEventId }]);
      await Promise.all([refresh(true), reloadSelected(booking.id)]);
    } catch (err) {
      toast.error(err.message || 'Could not update the order');
      refresh();
    } finally {
      setBusy([booking.id], false);
    }
  }, [refresh, reloadSelected, sayDone, setBusy]);

  /** The same move for several orders; those that fail stay where they are. Returns the ids that failed */
  const onBulkMove = useCallback(async (bookings, to) => {
    const todo = bookings.filter(b => !busyRef.current.has(b.id));
    if (!todo.length) return [];
    setBusy(todo.map(b => b.id), true);
    const done = [];
    const failed = [];
    const queue = [...todo];
    const worker = async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        try {
          const res = await api.patch(`/bookings/${b.id}/status`, { status: to });
          done.push({ booking: b, eventId: res.data?.undoEventId });
        } catch (err) { failed.push({ booking: b, message: err.message }); }
      }
    };
    await Promise.all(Array.from({ length: BULK_AT_ONCE }, worker));
    if (done.length) sayDone(done.length === 1 ? `1 order → ${moveLabel(to)}` : `${done.length} orders → ${moveLabel(to)}`, done);
    if (failed.length) toast.error(`${failed.map(f => `#${f.booking.orderNumber}`).join(', ')}: ${failed[0].message || 'Could not update the order'}`);
    await refresh(true);
    setBusy(todo.map(b => b.id), false);
    return failed.map(f => f.booking.id);
  }, [refresh, sayDone, setBusy]);

  const onMove = useCallback(async (booking, to) => {
    if (to === booking.status) return;
    if (to === 'delivered') { setDialog({ kind: 'deliver', booking }); return; }
    // Collected at the counter: take what's due, then hand over (one dialog, any payment first)
    if (to === 'collected') { setDialog({ kind: 'collectCounter', booking }); return; }
    if (needsReason(booking.status, to)) { setDialog({ kind: 'reason', booking, to }); return; }
    if (busyRef.current.has(booking.id)) return; // a second click on the same order
    setBusy([booking.id], true);
    try {
      const res = await api.patch(`/bookings/${booking.id}/status`, { status: to });
      sayDone(`#${booking.orderNumber} → ${moveLabel(to)}`, [{ booking, eventId: res.data?.undoEventId }]);
      await Promise.all([refresh(true), reloadSelected(booking.id)]);
    } catch (err) {
      toast.error(err.message || 'Could not update the order');
      refresh();
    } finally {
      setBusy([booking.id], false);
    }
  }, [refresh, reloadSelected, sayDone, setBusy]);

  return {
    selected, setSelected, dialog, busyIds, drivers, driversState, loadDrivers, retryDrivers,
    onMove, onStep, onPickupStart, onBulkMove, onDialog, onDetails, closeDialog, afterDialog, afterStep, refresh,
  };
}

/** The order popup and whichever step dialog is open (bound: the user works at one store) */
export function OrderDialogs({ wf, role, locations, storeName, bound }) {
  const { selected, dialog, drivers, driversState, loadDrivers, closeDialog, afterDialog, afterStep } = wf;
  const b = dialog?.booking;
  return (
    <>
      {selected && (
        <OrderDetailsModal
          order={selected}
          locations={locations}
          isManager={bound}
          role={role}
          storeName={storeName}
          busy={wf.busyIds.has(selected.id)}
          paused={Boolean(dialog)}
          onClose={() => wf.setSelected(null)}
          onHistory={(o) => wf.onDialog('history', o)}
          onMoved={(o) => { wf.setSelected(o); wf.refresh(true); }}
          onMove={wf.onMove}
          onPickupStart={wf.onPickupStart}
          onDialog={wf.onDialog}
        />
      )}
      {dialog?.kind === 'deliver' && <ConfirmDeliveredDialog booking={b} drivers={drivers} onClose={closeDialog} onDone={afterDialog} />}
      {/* Closed after the payment (or ready for pickup) was saved but before the handover: show the order as it is now */}
      {dialog?.kind === 'collectCounter' && <CollectAtCounterDialog booking={b} onClose={(changed) => (changed === true ? afterStep(b) : closeDialog())} onDone={afterDialog} />}
      {dialog?.kind === 'reason' && <ReasonDialog booking={b} to={dialog.to} onClose={closeDialog} onDone={afterDialog} />}
      {dialog?.kind === 'correct' && <CorrectionDialog booking={b} onClose={closeDialog} onDone={afterDialog} />}
      {dialog?.kind === 'history' && <OrderHistoryModal booking={b} onClose={closeDialog} />}
      {dialog?.kind === 'bill' && <BillPickupDialog booking={b} onClose={closeDialog} onDone={() => afterStep(b)} />}
      {dialog?.kind === 'assign' && <AssignPartnerDialog booking={b} drivers={drivers} driversState={driversState} onRetry={loadDrivers} onClose={closeDialog} onDone={() => afterStep(b)} />}
      {dialog?.kind === 'schedule' && <ScheduleDialog booking={b} onClose={closeDialog} onDone={() => afterStep(b)} />}
    </>
  );
}
