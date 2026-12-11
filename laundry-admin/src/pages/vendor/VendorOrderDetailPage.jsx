import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { vendorApi } from '../../api/vendor';
import { statusLabel, statusBadge, paymentBadge, rupees, formatDateTime } from '../../utils/orderStatus';
import { HiOutlineArrowLeft } from 'react-icons/hi';

function Line({ label, value, strong }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className={strong ? 'font-semibold text-gray-800' : 'text-sm text-gray-500'}>{label}</span>
      <span className={strong ? 'font-bold text-secondary' : 'text-sm font-medium text-gray-700'}>{value}</span>
    </div>
  );
}

export default function VendorOrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let alive = true;
    vendorApi.order(id)
      .then((r) => { if (alive) { setOrder(r.data); setState('ready'); } })
      .catch(() => { if (alive) setState('error'); });
    return () => { alive = false; };
  }, [id]);

  if (state === 'loading') return <div className="py-20 text-center text-gray-400">Loading…</div>;
  if (state === 'error' || !order) {
    return (
      <div className="py-20 text-center text-gray-500">
        <p>This order could not be found.</p>
        <Link to="/vendor/orders" className="text-primary hover:underline mt-2 inline-block">Back to orders</Link>
      </div>
    );
  }

  const pay = paymentBadge(order);
  const items = order.items || [];
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  const discount = num(order.discount);
  const delivery = num(order.deliveryFee);
  const gst = num(order.gstAmount ?? order.taxAmount);

  return (
    <div className="max-w-3xl">
      <Link to="/vendor/orders" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-primary mb-4">
        <HiOutlineArrowLeft className="w-4 h-4" /> Back to orders
      </Link>

      <div className="bg-white rounded-xl shadow-sm p-5 mb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-gray-800">{order.orderNumber || order.invoiceNumber || 'Order'}</h2>
            <p className="text-sm text-gray-400 mt-0.5">Placed {formatDateTime(order.createdAt || order.created_at)}</p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${statusBadge(order.status)}`}>{statusLabel(order.status)}</span>
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${pay.className}`}>{pay.text}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="font-semibold text-gray-800 mb-3">Customer</h3>
          <p className="text-sm text-gray-700">{order.customerName || '—'}</p>
          <p className="text-sm text-gray-500">{order.customerPhone || ''}</p>
          {order.customerEmail && <p className="text-sm text-gray-500">{order.customerEmail}</p>}
        </div>
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="font-semibold text-gray-800 mb-3">Fulfilment</h3>
          <Line label="Channel" value={order.orderType === 'offline' ? 'In-store (POS)' : 'Online'} />
          {order.timeSlot?.label && <Line label="Time slot" value={order.timeSlot.label} />}
          {order.paymentMethod && <Line label="Payment method" value={String(order.paymentMethod).toUpperCase()} />}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm p-5">
        <h3 className="font-semibold text-gray-800 mb-3">Items</h3>
        {items.length === 0 ? (
          <p className="text-sm text-gray-400">No line items recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-gray-400 text-xs uppercase">
                <tr>
                  <th className="text-left py-2 font-medium">Item</th>
                  <th className="text-center py-2 font-medium">Qty</th>
                  <th className="text-right py-2 font-medium">Price</th>
                  <th className="text-right py-2 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((it, i) => {
                  const qty = Number(it.quantity ?? it.qty ?? 1);
                  const price = Number(it.price ?? it.unitPrice ?? 0);
                  const amount = it.total != null ? Number(it.total) : qty * price;
                  return (
                    <tr key={it.id || i}>
                      <td className="py-2 text-gray-800">{it.name || it.itemName || it.serviceName || 'Item'}</td>
                      <td className="py-2 text-center text-gray-600">{qty}</td>
                      <td className="py-2 text-right text-gray-600">{rupees(price)}</td>
                      <td className="py-2 text-right font-medium">{rupees(amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t mt-4 pt-3">
          {order.subtotal != null && <Line label="Subtotal" value={rupees(order.subtotal)} />}
          {discount ? <Line label="Discount" value={`− ${rupees(discount)}`} /> : null}
          {delivery ? <Line label="Delivery" value={rupees(delivery)} /> : null}
          {gst ? <Line label="GST" value={rupees(gst)} /> : null}
          <Line label="Total" value={rupees(order.total)} strong />
        </div>
      </div>
    </div>
  );
}
