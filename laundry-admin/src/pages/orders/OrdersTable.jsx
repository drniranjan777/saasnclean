import { ltr } from '../../i18n';
import { statusLabel, statusBadge, rupees, formatDate, paymentPill } from '../../utils/orderStatus';
import { formatPhone, pieceCount, timeAgo, isUnbilled, initials, avatarTone } from './helpers';
import { ActionButton, orderActions } from './OrderCard';
import MenuButton from './MenuButton';

/** When the order finished (handed over), else when it is due */
const doneOrDue = (b) => {
  const done = b.deliveredAt || b.collectedAt;
  if (done) return { text: formatDate(done), title: `${b.deliveredAt ? 'Delivered' : 'Collected'} ${new Date(done).toLocaleString('en-IN')}` };
  const due = b.estimatedDeliveryDate || b.estimated_delivery_date;
  return due ? { text: `Due ${formatDate(`${due}T12:00:00+05:30`)}`, title: '' } : { text: '—', title: '' };
};

/**
 * The list view (History, and "see all" from a board column): one row per order. Each row offers the same next step
 * and "More" choices as the order's card, limited to what the signed-in role may do (role; isAdmin is the older
 * flag), so every view follows the same rules (nothing moves until a button is pressed).
 * isManager: the user works at one store, so the Store column is left out.
 * Fits a 1024px screen (tighter cells, Pieces from 1280px); narrower, it scrolls sideways inside its own box. The
 * row menus open on the screen itself (MenuButton is fixed), so the box never cuts them off.
 */
export default function OrdersTable({ bookings, now, isAdmin, role, isManager, storeName, busyIds, onMove, onDialog, onDetails }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {/* relative: hidden screen-reader text (the Actions heading) is placed against this box and scrolls with the
          table, instead of against the page, where it made the whole page scroll sideways on phones */}
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
            <tr>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left">Order</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left">Customer</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left hidden sm:table-cell">Type</th>
              {!isManager && <th scope="col" className="px-3 xl:px-4 py-3 text-left hidden md:table-cell">Store</th>}
              <th scope="col" className="px-3 xl:px-4 py-3 text-left hidden md:table-cell">Placed</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left hidden md:table-cell">Done / due</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left hidden xl:table-cell">Pieces</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left">Total</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left">Status</th>
              <th scope="col" className="px-3 xl:px-4 py-3 text-left"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bookings.map((b) => {
              const busy = busyIds.has(b.id);
              const store = storeName(b.locationId) || b.location?.name;
              const { primary, secondary, more } = orderActions(b, { isAdmin, role, storeName: store, onMove, onDialog, onDetails });
              const menu = secondary ? [secondary, ...more] : more;
              const created = b.createdAt || b.created_at;
              const when = doneOrDue(b);
              const pay = paymentPill(b);
              const ini = initials(b.customerName);
              return (
                <tr key={b.id} className={`hover:bg-slate-50/70 ${busy ? 'opacity-60' : ''}`} aria-busy={busy || undefined}>
                  <td className="px-3 xl:px-4 py-3">
                    <button type="button" onClick={() => onDetails(b)} className="font-bold text-secondary hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">{ltr(`#${b.orderNumber}`)}</button>
                  </td>
                  <td className="px-3 xl:px-4 py-3">
                    <button type="button" onClick={() => onDetails(b)} className="flex items-center gap-2.5 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 group">
                      <span className={`hidden sm:flex w-8 h-8 rounded-full items-center justify-center flex-shrink-0 text-xs font-bold ${ini ? avatarTone(b.customerName) : 'bg-slate-100 text-slate-400'}`} aria-hidden="true">{ini || '?'}</span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-secondary group-hover:underline truncate max-w-[12rem]">{b.customerName || (b.orderType === 'offline' ? 'Walk-in customer' : 'Customer')}</span>
                        {b.customerPhone && <span className="block text-xs text-slate-500">{formatPhone(b.customerPhone)}</span>}
                      </span>
                    </button>
                  </td>
                  <td className="px-3 xl:px-4 py-3 hidden sm:table-cell text-slate-600 whitespace-nowrap">{b.orderType === 'offline' ? 'Offline' : 'Online'}</td>
                  {!isManager && <td className="px-3 xl:px-4 py-3 hidden md:table-cell text-slate-600">{store || <span className="text-slate-300">—</span>}</td>}
                  <td className="px-3 xl:px-4 py-3 hidden md:table-cell text-slate-500 whitespace-nowrap" title={created ? new Date(created).toLocaleString('en-IN') : ''}>{timeAgo(created, now)}</td>
                  <td className="px-3 xl:px-4 py-3 hidden md:table-cell text-slate-500 whitespace-nowrap" title={when.title || undefined}>{when.text}</td>
                  <td className="px-3 xl:px-4 py-3 hidden xl:table-cell text-slate-600">{pieceCount(b)}</td>
                  <td className="px-3 xl:px-4 py-3 whitespace-nowrap">
                    <span className="block font-bold text-secondary">{isUnbilled(b) ? '—' : rupees(b.total)}</span>
                    <span className={`inline-block mt-0.5 px-1.5 rounded-full text-[11px] font-semibold ${pay.className}`}>{pay.text}</span>
                  </td>
                  <td className="px-3 xl:px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${statusBadge(b.status)}`}>{statusLabel(b.status)}</span>
                  </td>
                  <td className="px-3 xl:px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <ActionButton action={primary} busy={busy} className="!px-2.5 !py-1.5 !text-xs whitespace-nowrap" />
                      <MenuButton items={menu} iconOnly className="!min-h-0 !h-8 !w-8" />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
