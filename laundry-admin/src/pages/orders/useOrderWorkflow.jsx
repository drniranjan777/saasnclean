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

  const onMove = useCallback(async (booking, to) => {
    if (to === booking.status) return;
    if (to === 'delivered') { setDialog({ kind: 'deliver', booking }); return; }
    // Collected at the counter: take what's due, then hand over (one dialog, any payment first)
    if (to === 'collected') { setDialog({ kind: 'collectCounter', booking }); return; }
    if (needsReason(booking.status, to)) { setDialog({ kind: 'reason', booking, to }); return; }
    if (busyRef.current.has(booking.id)) return; // a second click on the same order
    busyRef.current.add(booking.id);
    setBusyIds(new Set(busyRef.current));
    try {
      await api.patch(`/bookings/${booking.id}/status`, { status: to });
      toast.success(`#${booking.orderNumber} → ${statusLabel(to)}`);
      await Promise.all([refresh(true), reloadSelected(booking.id)]);
    } catch (err) {
      toast.error(err.message || 'Could not update the order');
      refresh();
    } finally {
      busyRef.current.delete(booking.id);
      setBusyIds(new Set(busyRef.current));
    }
  }, [refresh, reloadSelected]);

  return {
    selected, setSelected, dialog, busyIds, drivers, driversState, loadDrivers, retryDrivers,
    onMove, onDialog, onDetails, closeDialog, afterDialog, afterStep, refresh,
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
