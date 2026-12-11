import { useState, useEffect, useMemo, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { vendorApi } from '../../api/vendor';
import { errMsg } from '../../utils/billing';
import { statusLabel, statusBadge, paymentBadge, rupees, formatDateTime } from '../../utils/orderStatus';
import {
  HiOutlineShoppingCart, HiOutlineTrash, HiOutlineSearch, HiPlus, HiMinus, HiOutlinePrinter, HiOutlineOfficeBuilding, HiCheckCircle,
} from 'react-icons/hi';

const LOCATION_STORAGE_KEY = 'admin_location_id';
const PAYMENT_METHODS = [
  { value: 'cod', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'wallet', label: 'Pay Later' },
];
const STATUS_OPTIONS = [['', 'All statuses'], ['confirmed', 'Confirmed'], ['in_process', 'In process'], ['ready', 'Ready'], ['ready_for_pickup', 'Ready for pickup'], ['collected', 'Collected'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']];
const rupee = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const newKey = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

// ---------- Orders list ----------
function StatCard({ label, value }) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-xl font-bold text-gray-800 mt-1">{value}</p>
    </div>
  );
}

function PosOrders() {
  const [storeNames, setStoreNames] = useState({});
  const [stats, setStats] = useState(null);
  const [data, setData] = useState({ orders: [], total: 0, page: 1, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    vendorApi.stores().then((r) => {
      const map = {};
      (Array.isArray(r.data) ? r.data : []).forEach((s) => { map[s.id] = s.name; });
      setStoreNames(map);
    }).catch(() => {});
    vendorApi.posStats().then((r) => setStats(r.data)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (search.trim()) params.search = search.trim();
      if (status) params.status = status;
      const r = await vendorApi.posOrders(params);
      setData(r.data || { orders: [], total: 0, page: 1, totalPages: 1 });
    } catch {
      setData({ orders: [], total: 0, page: 1, totalPages: 1 });
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);
  useEffect(() => { load(); }, [load]);
  const update = (fn) => { setPage(1); fn(); };

  return (
    <div>
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <StatCard label="Counter orders" value={stats.totalOfflineOrders ?? 0} />
          <StatCard label="Today" value={stats.todayOfflineOrders ?? 0} />
          <StatCard label="Revenue (paid)" value={rupee(stats.offlineRevenue)} />
          <StatCard label="Payment pending" value={stats.pendingPayments ?? 0} />
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm p-3 mb-4 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input value={search} onChange={(e) => update(() => setSearch(e.target.value))} placeholder="Order no., invoice, name or phone" className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm" />
        </div>
        <select value={status} onChange={(e) => update(() => setStatus(e.target.value))} className="px-3 py-2 border rounded-lg text-sm">
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-gray-400">Loading…</div>
        ) : data.orders.length === 0 ? (
          <div className="py-16 text-center text-gray-500">No counter orders yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Order</th>
                  <th className="text-left px-4 py-3 font-medium">Store</th>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-left px-4 py-3 font-medium">Payment</th>
                  <th className="text-right px-4 py-3 font-medium">Total</th>
                  <th className="text-left px-4 py-3 font-medium">Billed</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.orders.map((o) => {
                  const pay = paymentBadge(o);
                  return (
                    <tr key={o.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-secondary">{o.orderNumber || o.id.slice(0, 8)}</div>
                        {o.invoiceNumber && <div className="text-xs text-gray-400">{o.invoiceNumber}</div>}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{storeNames[o.locationId] || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="text-gray-800">{o.customerName || '—'}</div>
                        <div className="text-xs text-gray-400">{o.customerPhone || ''}</div>
                      </td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(o.status)}`}>{statusLabel(o.status)}</span></td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${pay.className}`}>{pay.text}</span></td>
                      <td className="px-4 py-3 text-right font-medium">{rupees(o.total)}</td>
                      <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{formatDateTime(o.createdAt || o.created_at)}</td>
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

// ---------- POS page (billing + orders) ----------
export default function VendorPosPage() {
  const [view, setView] = useState('bill'); // 'bill' | 'orders'
  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState(() => localStorage.getItem(LOCATION_STORAGE_KEY) || '');
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [loadingCat, setLoadingCat] = useState(false);
  const [activeCat, setActiveCat] = useState('all');
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState('');
  const [payment, setPayment] = useState('cod');
  const [payLater, setPayLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [idemKey, setIdemKey] = useState(newKey());

  useEffect(() => {
    vendorApi.stores().then((r) => {
      const list = Array.isArray(r.data) ? r.data.filter((s) => s.isActive) : [];
      setStores(list);
      setStoreId((cur) => (cur && list.some((s) => s.id === cur) ? cur : (list[0]?.id || '')));
    }).catch(() => setStores([]));
  }, []);

  const pickStore = (id) => {
    setStoreId(id);
    if (id) localStorage.setItem(LOCATION_STORAGE_KEY, id); else localStorage.removeItem(LOCATION_STORAGE_KEY);
  };

  const loadCatalogue = useCallback(async () => {
    if (!storeId) return;
    setLoadingCat(true);
    try {
      const res = await api.get('/categories');
      const cats = res.data || [];
      setCategories(cats);
      const perCat = await Promise.all(cats.map(async (c) => {
        try {
          const r = await api.get(`/categories/${c.id}/items`, { params: { limit: 200, locationId: storeId } });
          return (r.data?.items || []).map((i) => ({ id: i.id, name: i.name, price: parseFloat(i.price), categoryId: c.id }));
        } catch { return []; }
      }));
      setItems(perCat.flat());
    } catch {
      toast.error('Could not load items');
    } finally {
      setLoadingCat(false);
    }
  }, [storeId]);
  useEffect(() => { if (view === 'bill') loadCatalogue(); }, [loadCatalogue, view]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => (activeCat === 'all' || i.categoryId === activeCat) && (!q || i.name.toLowerCase().includes(q)));
  }, [items, activeCat, search]);

  const addItem = (it) => setCart((c) => {
    const found = c.find((l) => l.itemId === it.id);
    if (found) return c.map((l) => (l.itemId === it.id ? { ...l, quantity: l.quantity + 1 } : l));
    return [...c, { key: newKey(), itemId: it.id, name: it.name, quantity: 1, price: it.price }];
  });
  const setQty = (key, q) => setCart((c) => c.map((l) => (l.key === key ? { ...l, quantity: Math.max(1, Math.min(500, q)) } : l)));
  const setPrice = (key, p) => setCart((c) => c.map((l) => (l.key === key ? { ...l, price: p } : l)));
  const removeLine = (key) => setCart((c) => c.filter((l) => l.key !== key));

  const subtotal = cart.reduce((s, l) => s + (Number(l.price) || 0) * l.quantity, 0);
  const discountNum = Math.min(subtotal, Number(discount) || 0);

  const resetBill = () => { setCart([]); setCustomerName(''); setCustomerPhone(''); setDiscount(''); setPayment('cod'); setPayLater(false); setIdemKey(newKey()); setDone(null); };

  const createOrder = async () => {
    if (!storeId) { toast.error('Select a store first'); return; }
    if (!customerName.trim() || !customerPhone.trim()) { toast.error('Customer name and phone are required'); return; }
    if (cart.length === 0) { toast.error('Add at least one item'); return; }
    setBusy(true);
    try {
      const res = await vendorApi.posCreate({
        locationId: storeId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        items: cart.map((l) => ({ itemId: l.itemId, name: l.name, quantity: l.quantity, price: Number(l.price) || 0 })),
        discount: discountNum,
        paymentMethod: payLater ? 'wallet' : payment,
        paymentStatus: payLater ? 'pending' : 'paid',
        idempotencyKey: idemKey,
      });
      setDone(res.data);
      toast.success(`Order ${res.data?.booking?.orderNumber || ''} created`);
    } catch (err) {
      toast.error(errMsg(err, 'Could not create the order'));
    } finally {
      setBusy(false);
    }
  };

  const Tabs = (
    <div className="inline-flex rounded-lg border overflow-hidden text-sm">
      {[['bill', 'New bill'], ['orders', 'Orders']].map(([v, l]) => (
        <button key={v} onClick={() => setView(v)} className={`px-4 py-1.5 ${view === v ? 'bg-primary text-white' : 'text-gray-600'}`}>{l}</button>
      ))}
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h2 className="text-2xl font-bold text-gray-800">Counter (POS)</h2>
        {Tabs}
        {view === 'bill' && (
          <div className="flex items-center gap-2 ml-auto">
            <HiOutlineOfficeBuilding className="w-5 h-5 text-gray-400" />
            <select value={storeId} onChange={(e) => pickStore(e.target.value)} className="border rounded-lg px-3 py-2 text-sm">
              {stores.length === 0 && <option value="">No active stores</option>}
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
      </div>

      {view === 'orders' ? <PosOrders /> : done ? (
        <div className="max-w-xl mx-auto">
          <div className="bg-white rounded-2xl shadow-sm p-8 text-center">
            <HiCheckCircle className="w-14 h-14 text-green-500 mx-auto" />
            <h2 className="text-2xl font-bold text-gray-800 mt-3">Order created</h2>
            <p className="text-gray-500 mt-1">#{done.booking?.orderNumber} · Invoice {done.invoiceNumber}</p>
            <p className="text-3xl font-bold text-gray-900 mt-4">{rupee(done.booking?.total)}</p>
            <p className="text-sm text-gray-500">{done.payment?.paymentState === 'paid' ? 'Paid in full' : 'Payment pending'}</p>
            <div className="flex flex-wrap justify-center gap-2 mt-6">
              {done.links?.invoice && <a href={done.links.invoice} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-4 py-2 border rounded-lg text-sm"><HiOutlinePrinter className="w-4 h-4" /> Print invoice</a>}
              {done.links?.tags && <a href={done.links.tags} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-4 py-2 border rounded-lg text-sm"><HiOutlinePrinter className="w-4 h-4" /> Print tags</a>}
            </div>
            <div className="flex justify-center gap-2 mt-6">
              <button onClick={resetBill} className="px-6 py-2.5 bg-primary text-white rounded-lg font-medium hover:bg-primary-dark">New bill</button>
              <button onClick={() => { resetBill(); setView('orders'); }} className="px-6 py-2.5 border rounded-lg font-medium text-gray-700">View orders</button>
            </div>
          </div>
        </div>
      ) : !storeId ? (
        <div className="bg-white rounded-xl shadow-sm py-16 text-center text-gray-500">Add an active store before billing at the counter.</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Catalogue */}
          <div className="lg:col-span-3 bg-white rounded-xl shadow-sm p-4">
            <div className="relative mb-3">
              <HiOutlineSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items…" className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm" />
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-2 mb-2">
              {[{ id: 'all', name: 'All' }, ...categories].map((c) => (
                <button key={c.id} onClick={() => setActiveCat(c.id)} className={`px-3 py-1.5 rounded-full text-sm whitespace-nowrap ${activeCat === c.id ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}>{c.name}</button>
              ))}
            </div>
            {loadingCat ? (
              <div className="py-16 text-center text-gray-400">Loading items…</div>
            ) : shown.length === 0 ? (
              <div className="py-16 text-center text-gray-400">No items{search ? ' match your search' : ' for this store'}.</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[60vh] overflow-y-auto">
                {shown.map((it) => (
                  <button key={it.id} onClick={() => addItem(it)} className="text-left border rounded-lg p-3 hover:border-primary hover:bg-primary/5">
                    <p className="text-sm font-medium text-gray-800 line-clamp-2">{it.name}</p>
                    <p className="text-xs text-gray-500 mt-1">{rupee(it.price)}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bill */}
          <div className="lg:col-span-2 bg-white rounded-xl shadow-sm p-4 flex flex-col">
            <div className="flex items-center gap-2 mb-3 text-gray-800 font-semibold"><HiOutlineShoppingCart className="w-5 h-5" /> Bill</div>

            <div className="grid grid-cols-2 gap-2 mb-3">
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer name" className="border rounded-lg px-3 py-2 text-sm" />
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 10))} placeholder="Phone" className="border rounded-lg px-3 py-2 text-sm" />
            </div>

            <div className="flex-1 overflow-y-auto max-h-[36vh] divide-y">
              {cart.length === 0 ? (
                <p className="text-sm text-gray-400 py-8 text-center">Tap items to add them.</p>
              ) : cart.map((l) => (
                <div key={l.key} className="py-2 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-800 truncate">{l.name}</p>
                    <div className="flex items-center gap-1 mt-1">
                      <input type="number" value={l.price} onChange={(e) => setPrice(l.key, e.target.value)} className="w-16 border rounded px-1.5 py-0.5 text-xs" />
                      <span className="text-xs text-gray-400">× {l.quantity}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => setQty(l.key, l.quantity - 1)} className="w-6 h-6 border rounded flex items-center justify-center"><HiMinus className="w-3 h-3" /></button>
                    <button onClick={() => setQty(l.key, l.quantity + 1)} className="w-6 h-6 border rounded flex items-center justify-center"><HiPlus className="w-3 h-3" /></button>
                    <button onClick={() => removeLine(l.key)} className="w-6 h-6 border rounded flex items-center justify-center text-red-500"><HiOutlineTrash className="w-3 h-3" /></button>
                  </div>
                  <span className="text-sm font-medium text-gray-700 w-16 text-right">{rupee((Number(l.price) || 0) * l.quantity)}</span>
                </div>
              ))}
            </div>

            <div className="mt-3 pt-3 border-t space-y-1.5 text-sm">
              <div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{rupee(subtotal)}</span></div>
              <div className="flex justify-between items-center text-gray-600">
                <span>Discount</span>
                <input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className="w-24 border rounded px-2 py-1 text-right text-sm" />
              </div>
              <div className="flex justify-between font-semibold text-gray-900"><span>Payable (before GST)</span><span>{rupee(subtotal - discountNum)}</span></div>
              <p className="text-xs text-gray-400">GST and rounding are applied on the final bill.</p>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {PAYMENT_METHODS.map((m) => {
                const active = m.value === 'wallet' ? payLater : (!payLater && payment === m.value);
                return (
                  <button key={m.value} onClick={() => { if (m.value === 'wallet') { setPayLater(true); } else { setPayLater(false); setPayment(m.value); } }}
                    className={`py-2 rounded-lg text-xs font-medium border ${active ? 'bg-primary text-white border-primary' : 'border-gray-200 text-gray-600'}`}>{m.label}</button>
                );
              })}
            </div>

            <button disabled={busy} onClick={createOrder} className="mt-3 py-3 bg-primary text-white rounded-lg font-semibold hover:bg-primary-dark disabled:opacity-50">
              {busy ? 'Creating…' : 'Create order'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
