import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineSearch } from 'react-icons/hi';
import superApi from '../../api/superadmin';
import { errMsg } from '../../utils/billing';

const STATES = [
  { key: '', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'trial', label: 'Trial' },
  { key: 'expiring', label: 'Ending in 7 days' },
  { key: 'cancelled', label: 'Cancelled (still running)' },
  { key: 'ended', label: 'Ended' },
];
const BADGE = {
  active: 'bg-green-100 text-green-700',
  trial: 'bg-yellow-100 text-yellow-800',
  cancelled: 'bg-orange-100 text-orange-700',
  ended: 'bg-gray-200 text-gray-600',
};
const STATE_LABEL = { active: 'Active', trial: 'Trial', cancelled: 'Cancelled', ended: 'Ended' };
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Super Admin → every customer's subscription, across all stores */
export default function SuperSubscriptionsPage() {
  const [state, setState] = useState('');
  const [planId, setPlanId] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [busy, setBusy] = useState(null);
  const [reloadKey, setReloadKey] = useState(0); // bumped after an action, so the list reloads with the current filters
  const latest = useRef(0); // only the newest request may fill the table

  useEffect(() => { superApi.get('/plans').then(r => setPlans(r.data)).catch(() => {}); }, []);
  // Search as you type, a moment after the last key (back to page 1 only when the search really changed)
  const queryRef = useRef('');
  useEffect(() => {
    const t = setTimeout(() => {
      const q = search.trim();
      if (q === queryRef.current) return;
      queryRef.current = q;
      setQuery(q);
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const id = ++latest.current;
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (state) params.set('state', state);
    if (planId) params.set('planId', planId);
    if (query) params.set('search', query);
    superApi.get(`/subscriptions?${params}`).then((r) => {
      if (id !== latest.current) return;
      setData(r.data);
      // An action can move the last row of the last page out of the filter: show the new last page
      const last = Math.max(1, r.data.pagination?.pages || 0);
      if (page > last) setPage(last);
    }).catch((err) => {
      if (id !== latest.current) return;
      toast.error(errMsg(err));
      // Don't leave 'Loading...' or the previous filter's rows on screen
      setData(d => ({ subscriptions: [], totals: d?.totals || {}, pagination: null }));
    });
  }, [state, planId, query, page, reloadKey]);

  const act = async (s, kind) => {
    const who = s.customer?.name || s.customer?.phone || 'this customer';
    let body = {};
    let path;
    if (kind === 'extend') {
      const days = prompt(`Add how many days to ${who}'s ${s.plan?.name || ''} plan? (1 to 365)`, '30');
      if (days === null) return;
      body = { days: Number(days) };
      path = 'extend';
    } else if (kind === 'cancel') {
      if (!confirm(`Cancel ${who}'s ${s.plan?.name || ''} plan? It won't renew; the benefits stay until ${day(s.endDate)}. No refund is made.`)) return;
      path = 'cancel';
    } else {
      if (!confirm(`End ${who}'s ${s.plan?.name || ''} plan now? The discount and free delivery stop at once. No refund is made.`)) return;
      body = { endNow: true };
      path = 'cancel';
    }
    setBusy(s.id);
    try {
      const res = await superApi.post(`/subscriptions/${s.id}/${path}`, body);
      toast.success(res.message, { duration: 6000 });
      setReloadKey(k => k + 1);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const totals = data?.totals || {};
  const tiles = [
    ['Active', totals.active, 'active'], ['Trial', totals.trial, 'trial'], ['Ending in 7 days', totals.expiring, 'expiring'],
    ['Cancelled, still running', totals.cancelled, 'cancelled'], ['Ended', totals.ended, 'ended'],
  ];
  const pg = data?.pagination;

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800">Customer Subscriptions</h2>
      <p className="text-sm text-gray-500 mb-5">Every customer's plan, across all stores.</p>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {tiles.map(([label, n, key]) => (
          <button key={key} onClick={() => { setState(state === key ? '' : key); setPage(1); }}
            className={`text-left bg-white rounded-xl shadow-sm p-3 border-2 ${state === key ? 'border-slate-700' : 'border-transparent'} hover:border-slate-300`}>
            <p className="text-xs text-gray-500">{label}</p>
            <p className="text-2xl font-bold text-gray-800">{n ?? '—'}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-col md:flex-row gap-3 mb-4">
        <label className="relative flex-1">
          <HiOutlineSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer name, mobile or email" aria-label="Search customers"
            className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm" />
        </label>
        <select value={state} onChange={(e) => { setState(e.target.value); setPage(1); }} className="px-3 py-2 border rounded-lg text-sm" aria-label="State">
          {STATES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={planId} onChange={(e) => { setPlanId(e.target.value); setPage(1); }} className="px-3 py-2 border rounded-lg text-sm" aria-label="Plan">
          <option value="">All plans</option>
          {plans.map(p => <option key={p.id} value={p.id}>{p.name}{p.isActive ? '' : ' (off)'}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-3">Customer</th>
              <th className="text-left px-4 py-3">Plan</th>
              <th className="text-left px-4 py-3">State</th>
              <th className="text-left px-4 py-3">Started</th>
              <th className="text-left px-4 py-3">Ends</th>
              <th className="text-right px-4 py-3">Paid</th>
              <th className="text-right px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data === null ? <tr><td colSpan={7} className="text-center text-gray-400 py-8">Loading...</td></tr>
              : data.subscriptions.length === 0 ? <tr><td colSpan={7} className="text-center text-gray-400 py-8">No subscriptions match.</td></tr>
                : data.subscriptions.map(s => (
                  <tr key={s.id} className="border-t">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-800">{s.customer?.name || 'No name'}</p>
                      <p className="text-xs text-gray-500">{s.customer?.phone}{s.customer?.email ? ` · ${s.customer.email}` : ''}</p>
                    </td>
                    <td className="px-4 py-3">{s.plan?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${BADGE[s.state]}`}>{STATE_LABEL[s.state]}</span>
                      {s.state === 'cancelled' && <p className="text-[11px] text-gray-500 mt-1">benefits until the end date</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{day(s.startDate)}</td>
                    <td className="px-4 py-3 text-gray-600">{day(s.endDate)}</td>
                    <td className="px-4 py-3 text-right">₹{Number(s.amountPaid || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5 flex-wrap">
                        <button disabled={busy === s.id} onClick={() => act(s, 'extend')} className="px-2 py-1 text-xs rounded-md bg-slate-100 hover:bg-slate-200 disabled:opacity-50">Extend</button>
                        {(s.state === 'active' || s.state === 'trial') && <button disabled={busy === s.id} onClick={() => act(s, 'cancel')} className="px-2 py-1 text-xs rounded-md bg-orange-50 text-orange-700 hover:bg-orange-100 disabled:opacity-50">Cancel</button>}
                        {s.state !== 'ended' && <button disabled={busy === s.id} onClick={() => act(s, 'end')} className="px-2 py-1 text-xs rounded-md bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50">End now</button>}
                      </div>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {(page > 1 || pg?.pages > 1) && (
        <div className="flex items-center justify-between mt-4 text-sm text-gray-600">
          <span>{pg ? `${pg.total} subscriptions · page ${pg.page} of ${pg.pages}` : `Page ${page}`}</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="px-3 py-1.5 border rounded-lg disabled:opacity-40">Previous</button>
            <button disabled={!pg || page >= pg.pages} onClick={() => setPage(p => p + 1)} className="px-3 py-1.5 border rounded-lg disabled:opacity-40">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
