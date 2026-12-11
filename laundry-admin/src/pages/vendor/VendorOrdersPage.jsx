import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { vendorApi } from '../../api/vendor';
import { statusLabel, statusBadge, paymentBadge, rupees, formatDateTime } from '../../utils/orderStatus';
import { HiOutlineSearch, HiChevronRight } from 'react-icons/hi';

const PAYMENTS = [['', 'All payments'], ['paid', 'Paid'], ['pending', 'Pending'], ['refunded', 'Refunded'], ['failed', 'Failed']];
const TYPES = [['', 'All channels'], ['online', 'Online'], ['offline', 'In-store (POS)']];

export default function VendorOrdersPage() {
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState({
    search: '',
    paymentStatus: searchParams.get('payment') || '',
    orderType: searchParams.get('type') || '',
    date: searchParams.get('date') || '',
  });
  const [data, setData] = useState({ orders: [], total: 0, page: 1, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.paymentStatus) params.paymentStatus = filters.paymentStatus;
      if (filters.orderType) params.orderType = filters.orderType;
      if (filters.date) { params.dateFrom = filters.date; params.dateTo = filters.date; }
      const res = await vendorApi.orders(params);
      setData(res.data || { orders: [], total: 0, page: 1, totalPages: 1 });
    } catch {
      setData({ orders: [], total: 0, page: 1, totalPages: 1 });
    } finally {
      setLoading(false);
    }
  }, [page, filters]);

  useEffect(() => { load(); }, [load]);
  const update = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-800">Orders</h2>
        <span className="text-sm text-gray-400">{data.total} total</span>
      </div>

      <div className="bg-white rounded-xl shadow-sm p-3 mb-4 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={filters.search}
            onChange={(e) => update({ search: e.target.value })}
            placeholder="Order no., invoice, name or phone"
            className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
        <select value={filters.paymentStatus} onChange={(e) => update({ paymentStatus: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
          {PAYMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={filters.orderType} onChange={(e) => update({ orderType: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
          {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input type="date" value={filters.date} onChange={(e) => update({ date: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-gray-400">Loading…</div>
        ) : data.orders.length === 0 ? (
          <div className="py-16 text-center text-gray-500">No orders match these filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Order</th>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-left px-4 py-3 font-medium">Payment</th>
                  <th className="text-right px-4 py-3 font-medium">Total</th>
                  <th className="text-left px-4 py-3 font-medium">Placed</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.orders.map((o) => {
                  const pay = paymentBadge(o);
                  return (
                    <tr key={o.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-secondary">{o.orderNumber || o.invoiceNumber || o.id.slice(0, 8)}</td>
                      <td className="px-4 py-3">
                        <div className="text-gray-800">{o.customerName || '—'}</div>
                        <div className="text-xs text-gray-400">{o.customerPhone || ''}</div>
                      </td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(o.status)}`}>{statusLabel(o.status)}</span></td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${pay.className}`}>{pay.text}</span></td>
                      <td className="px-4 py-3 text-right font-medium">{rupees(o.total)}</td>
                      <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{formatDateTime(o.createdAt || o.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <Link to={`/vendor/orders/${o.id}`} className="inline-flex items-center gap-0.5 text-primary text-xs font-medium hover:underline">
                          View <HiChevronRight className="w-4 h-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {data.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border rounded-lg text-sm disabled:opacity-40">Previous</button>
          <span className="text-sm text-gray-500">Page {data.page} of {data.totalPages}</span>
          <button disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border rounded-lg text-sm disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
