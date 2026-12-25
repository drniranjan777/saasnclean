import { useCallback, useEffect, useState } from 'react';
import superApi from '../../../api/superadmin';
import PaymentsTable, { STATES } from '../PaymentsTable';
import { plain } from './shared';

const OWN = '-'; // this server's own store has no code
const money = (n, symbol) => `${symbol}${n.toLocaleString(symbol === '₹' ? 'en-IN' : 'en-GB', { maximumFractionDigits: 2 })}`;

/** Super Admin → Website → Payments: what the owners of all stores paid us for their plan, and what failed */
export default function PaymentsPage() {
  const [data, setData] = useState(null); const [down, setDown] = useState(''); const [busy, setBusy] = useState(false);
  const [state, setState] = useState(''); const [store, setStore] = useState('');
  const load = useCallback(() => { setBusy(true); return superApi.get('/website/stores/payments').then((r) => { setData(r.data); setDown(''); }).catch((e) => setDown(e.message || 'No answer')).finally(() => setBusy(false)); }, []);
  useEffect(() => { load(); }, [load]);

  const all = data?.payments || [];
  const stores = [...new Map(all.map((p) => [p.code || OWN, p.name]))].sort((a, b) => a[1].localeCompare(b[1]));
  const ofStore = all.filter((p) => !store || (p.code || OWN) === store);
  const shown = ofStore.filter((p) => !state || p.state === state);
  const now = new Date();
  const month = {}; // received this month, by currency; test payments are no money
  ofStore.filter((p) => p.state === 'paid' && !p.test && new Date(p.paidAt).getMonth() === now.getMonth() && new Date(p.paidAt).getFullYear() === now.getFullYear()).forEach((p) => { month[p.symbol] = (month[p.symbol] || 0) + p.amount; });

  return (
    <div className="max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-2xl font-bold text-gray-800">Payments</h2><p className="text-sm text-gray-500">What the owners of your stores paid you for their plan, and what they started but did not pay. What their customers pay is not here.</p></div>
        <button type="button" className={plain} disabled={busy} onClick={load}>{busy ? 'Loading…' : 'Refresh'}</button>
      </div>
      {down && <p className="text-sm text-red-700" role="alert">{down} <button type="button" className="underline" onClick={load}>Try again</button></p>}
      {data?.unread.length > 0 && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-5 py-3">The payments of {data.unread.join(', ')} could not be read now, so they are missing below.</p>}
      {!data ? !down && <p className="text-gray-400">Loading…</p> : (
        <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <p className="text-sm text-gray-600">Received this month: <b className="text-gray-800">{Object.entries(month).map(([s, n]) => money(n, s)).join(' + ') || 'nothing yet'}</b></p>
          <div className="flex flex-wrap items-center gap-2">
            {[['', 'All'], ...Object.entries(STATES).map(([k, [label]]) => [k, label])].map(([k, label]) => (
              <button key={k} type="button" aria-pressed={state === k} onClick={() => setState(k)} className={`px-3 py-1.5 rounded-full text-sm border ${state === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label} ({ofStore.filter((p) => !k || p.state === k).length})</button>
            ))}
            <select aria-label="Store" value={store} onChange={(e) => setStore(e.target.value)} className="border rounded-lg px-3 py-1.5 text-sm text-gray-800 bg-white sm:ml-auto">
              <option value="">All stores</option>{stores.map(([code, name]) => <option key={code} value={code}>{name}{code !== OWN && ` (${code})`}</option>)}
            </select>
          </div>
          {all.length > 0 && !shown.length ? <p className="text-sm text-gray-500">No payments like this.</p> : <PaymentsTable payments={shown} stores />}
          <p className="text-xs text-gray-500">A failed payment shows here within about 10 minutes, with Razorpay’s reason. Failed and not completed payments add no time to a store. Stores on a server of their own are not in this list.</p>
        </section>
      )}
    </div>
  );
}
