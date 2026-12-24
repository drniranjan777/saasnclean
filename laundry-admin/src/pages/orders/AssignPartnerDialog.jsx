import { useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { Dialog, Field, inputClass, SubmitButton, CancelButton } from '../../components/OrderWorkflow';

/**
 * Pick the partner for an order. For a new app order this accepts it, and the pickup boy may be chosen later; for a scheduled pickup it changes who collects it; later it sets who delivers it.
 * driversState says whether the store's partner list loaded (loading | ok | error), so a failed load isn't taken
 * for "this store has no partners".
 */
export default function AssignPartnerDialog({ booking, drivers, driversState = 'ok', onRetry, onClose, onDone }) {
  const choices = drivers.filter(d => !booking.locationId || !d.locationId || d.locationId === booking.locationId);
  const [driverId, setDriverId] = useState(booking.driverId && choices.some(d => d.id === booking.driverId) ? booking.driverId : '');
  const [busy, setBusy] = useState(false);
  const accepts = ['pending', 'confirmed'].includes(booking.status) && !booking.driverId; // a new app order
  const pickup = ['pending', 'confirmed', 'pickup_scheduled'].includes(booking.status) && booking.orderType !== 'offline';
  const ready = driversState === 'ok' || choices.length > 0;

  const save = async () => {
    if ((!driverId && !accepts) || busy) return;
    setBusy(true);
    try {
      // expectedDriverId: the server refuses if someone else changed the partner since this card was loaded
      if (!driverId) await api.patch(`/bookings/${booking.id}/status`, { status: 'pickup_scheduled' });
      else await api.post(`/admin/bookings/${booking.id}/assign-driver`, { driverId, expectedDriverId: booking.driverId ?? null });
      toast.success(accepts ? `#${booking.orderNumber} → Order accepted` : pickup ? 'Pickup boy assigned' : 'Delivery partner assigned');
      onDone();
    } catch (err) {
      toast.error(err.message || 'Could not assign the partner');
      // The order changed meanwhile (another person, or it moved on): show it as it is now
      if (/someone else just changed|can't get a partner now/i.test(err.message || '')) onDone();
      else setBusy(false);
    }
  };

  const title = accepts ? 'Accept order' : pickup ? 'Pickup boy' : 'Delivery partner';
  return (
    <Dialog
      title={title}
      subtitle={`Order #${booking.orderNumber}${booking.customerName ? ` · ${booking.customerName}` : ''}`}
      onClose={onClose}
      footer={<><CancelButton onClick={onClose} /><SubmitButton busy={busy} disabled={(!driverId && !accepts) || (!!driverId && driverId === booking.driverId)} onClick={save} tone="bg-primary hover:bg-primary-dark">{accepts ? 'Accept order' : 'Assign'}</SubmitButton></>}
    >
      {!ready ? (
        driversState === 'error' ? (
          <div className="text-sm text-red-600">
            Couldn't load the delivery partners.{' '}
            {onRetry && <button type="button" onClick={onRetry} className="underline font-medium">Try again</button>}
          </div>
        ) : <p className="text-sm text-gray-500">Loading delivery partners…</p>
      ) : choices.length === 0 ? (
        <p className="text-sm text-gray-500">No active delivery partner works at this order's store. Add one under More → Delivery partners.</p>
      ) : (
        <Field label={pickup ? 'Pickup boy' : 'Delivery partner'}>
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={inputClass} autoFocus>
            {accepts ? <option value="">Choose later</option> : <option value="" disabled>{pickup ? 'Choose a pickup boy' : 'Choose a partner'}</option>}
            {choices.map(d => (
              <option key={d.id} value={d.id}>{d.name}{d.activeOrders != null ? ` · ${d.activeOrders} active order${d.activeOrders === 1 ? '' : 's'}` : ''}</option>
            ))}
          </select>
        </Field>
      )}
      {accepts && ready && choices.length > 0 && <p className="text-xs text-gray-500">The order moves to Pickup. A pickup boy chosen here sees it in his app.</p>}
      {booking.status === 'pending' && <p className="text-xs text-amber-700">Online payment isn't complete for this order: confirm with the customer how they'll pay.</p>}
    </Dialog>
  );
}
