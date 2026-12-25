import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import superApi from '../../api/superadmin';
import { errMsg } from '../../utils/billing';
import IntegrationCard from '../../components/IntegrationCard';
import WebhookAddress from './WebhookAddress';
import { AddMonths, StoresAllowed, UsageCounts } from './StoreAccountControls';

const NAMES = { monthly: 'Monthly', yearly: 'Yearly' };
const amount = (n, symbol) => `${symbol}${Number(n).toLocaleString(symbol === '₹' ? 'en-IN' : 'en-GB', { maximumFractionDigits: 2 })}`;
const money = (p) => amount(p.amount, p.symbol);
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const input = 'mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800';
const button = 'px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50';

/** What a store in one country pays us for one of the two plans */
function PlanCard({ period, plan, country, onSave, busy }) {
  const [form, setForm] = useState({});
  useEffect(() => { setForm({ price: plan ? String(plan.price) : '', taxPercent: String(plan ? plan.taxPercent : country.planTax.percent), description: plan?.description || '', isActive: plan ? plan.isActive : true }); }, [plan, country]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const price = Number(form.price) || 0;
  const tax = Math.round(price * (Number(form.taxPercent) || 0)) / 100;
  const id = `${country.code}-${period}`;
  return (
    <section aria-labelledby={id} className="rounded-xl border p-5">
      <div className="flex items-center justify-between mb-3">
        <h4 id={id} className="font-semibold text-gray-800">{NAMES[period]} plan</h4>
        <span className={`text-xs px-2 py-1 rounded-full ${plan?.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{!plan ? 'Not created' : plan.isActive ? 'On sale' : 'Off'}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-gray-500">Price for one {period === 'yearly' ? 'year' : 'month'} ({country.currency})<input type="number" min="1" step="0.01" value={form.price ?? ''} onChange={(e) => set('price', e.target.value)} className={input} /></label>
        <label className="text-xs text-gray-500">{country.planTax.name} added on top (%)<input type="number" min="0" max="100" step="0.01" value={form.taxPercent ?? ''} onChange={(e) => set('taxPercent', e.target.value)} className={input} /></label>
      </div>
      {price > 0 && <p className="mt-3 text-sm text-gray-600">The owner pays <b className="text-gray-800">{amount(price + tax, country.symbol)}</b>{tax > 0 ? ` (${amount(price, country.symbol)} + ${amount(tax, country.symbol)} ${country.planTax.name})` : ''}</p>}
      <label className="block mt-3 text-xs text-gray-500">What it includes (optional)<textarea rows={2} maxLength={300} value={form.description || ''} onChange={(e) => set('description', e.target.value)} className={input} /></label>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.isActive} onChange={(e) => set('isActive', e.target.checked)} />The owner can buy it</label>
      <button type="button" disabled={busy || !form.price} onClick={() => onSave(period, { ...form, country: country.code, price: Number(form.price), taxPercent: Number(form.taxPercent) })} className={`${button} mt-4 bg-slate-800 text-white`}>{plan ? 'Save plan' : 'Create plan'}</button>
    </section>
  );
}

const STATUS = { off: ['No subscription (never locks)', 'bg-gray-100 text-gray-700'], trial: ['Free trial', 'bg-amber-100 text-amber-800'], active: ['Active', 'bg-green-100 text-green-700'], ended: ['Ended: the store is locked', 'bg-red-100 text-red-700'] };

/** Super Admin → Store subscription: what this store pays us. */
export default function SuperStorePage() {
  const [data, setData] = useState(null);
  const [keys, setKeys] = useState(null);
  const [hook, setHook] = useState(null); // apart from the keys: saving it must not empty a key just typed
  const [busy, setBusy] = useState(false);
  const [end, setEnd] = useState('');
  const [planCountry, setPlanCountry] = useState(''); // the country whose plans are open; the store's own at first
  const load = () => superApi.get('/store-account').then((r) => setData(r.data)).catch((err) => toast.error(errMsg(err)));
  const loadKeys = () => superApi.get('/integrations').then((r) => { setKeys(r.data.platform_razorpay); setHook(r.data.platform_razorpay); load(); }).catch((err) => toast.error(errMsg(err)));
  useEffect(() => { loadKeys(); }, []);
  if (!data) return <p className="text-gray-400 text-center py-12">Loading…</p>;

  const send = async (method, path, body) => {
    setBusy(true);
    try {
      const res = await superApi[method](`/store-account${path}`, body);
      setData(res.data);
      toast.success(res.message);
      return true;
    } catch (err) { toast.error(errMsg(err), { duration: 6000 }); return false; } finally { setBusy(false); }
  };
  const [status, tone] = STATUS[data.status];
  const planOf = (p, code = data.country.code) => data.plans.find((x) => x.country === code && x.period === p);
  const shown = data.countries.find((c) => c.code === (planCountry || data.country.code));

  return (
    <div className="max-w-5xl space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">Store subscription</h2>
        <p className="text-sm text-gray-500">What this store's owner pays us to use NClean POS. When it ends, the panel and the owner app lock and the customer app takes no new orders until the owner renews. Nothing is deleted.</p>
      </div>

      <section className="bg-white rounded-xl shadow-sm p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`px-3 py-1.5 rounded-full text-sm font-semibold ${tone}`}>{status}</span>
          {data.endsOn && <span className="text-sm text-gray-600">{data.locked ? 'Ended on' : 'Works until the end of'} {day(data.endsOn)}{!data.locked && ` (${data.daysLeft} day${data.daysLeft === 1 ? '' : 's'} after today)`}</span>}
          {data.period && data.status === 'active' && <span className="text-sm text-gray-600">{NAMES[data.period] ? `${NAMES[data.period]} plan` : `Last given: ${data.period}`}</span>}
        </div>
        <div className="mt-4 pt-4 border-t"><AddMonths account={data} months={data.months} symbol={data.country.symbol} busy={busy} onAdd={(body) => send('post', '/months', body)} /></div>
        <div className="mt-4 pt-4 border-t"><StoresAllowed stores={data.stores} busy={busy} onSave={(allowed) => send('put', '/limit', { allowed })} /></div>
        <div className="flex flex-wrap items-end gap-3 mt-4 pt-4 border-t">
          {data.status !== 'active' && <button type="button" disabled={busy} onClick={() => window.confirm(`Start a ${data.trialDays}-day free trial from today?`) && send('post', '/trial', {})} className={`${button} bg-slate-800 text-white`}>Start {data.trialDays}-day trial</button>}
          <label className="text-xs text-gray-500">Change the last day<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={input} /></label>
          <button type="button" disabled={busy || !end} onClick={() => window.confirm(`Set the last day to ${day(end)}? A day in the past locks the store now.`) && send('post', '/end-date', { date: end }).then((ok) => ok && setEnd(''))} className={`${button} border`}>Save last day</button>
          {data.status !== 'off' && <button type="button" disabled={busy} onClick={() => window.confirm('Switch the subscription off? The store then works without an end date and is never locked.') && send('post', '/off')} className={`${button} border ml-auto text-red-700`}>Switch subscription off</button>}
        </div>
      </section>

      <section className="bg-white rounded-xl shadow-sm p-5">
        <h3 className="font-semibold text-gray-800 mb-3">Usage of this store</h3>
        <UsageCounts sms={data.usage.sms} whatsapp={data.usage.whatsapp.month} />
        <p className="mt-3 text-xs text-gray-500">SMS are login codes sent to customers and partners. WhatsApp counts how often staff opened a customer’s chat from an order; whether they pressed Send is not known.</p>
      </section>

      <section className="bg-white rounded-xl shadow-sm p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-800">Plans by country</h3>
            <p className="text-sm text-gray-500 mt-1">Each country has its own prices. This store is in {data.country.name}, so its owner sees only that country's plans.</p>
          </div>
          <label className="text-xs text-gray-500">Plans for
            <select value={shown.code} onChange={(e) => setPlanCountry(e.target.value)} className={input}>
              {data.countries.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.currency}){data.plans.some((p) => p.country === c.code) ? '' : ' - no plans yet'}</option>)}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          {['monthly', 'yearly'].map((p) => <PlanCard key={`${shown.code}-${p}`} period={p} plan={planOf(p, shown.code)} country={shown} busy={busy} onSave={(period, body) => send('put', `/plans/${period}`, body)} />)}
        </div>
      </section>

      <section className="bg-white rounded-xl shadow-sm p-5">
        <h3 className="font-semibold text-gray-800">Country and language</h3>
        <p className="text-sm text-gray-500 mt-1">Decides which plans the owner sees, the currency in the panel and the apps, and which payment gateways the owner can connect.</p>
        <div className="flex flex-wrap items-end gap-4 mt-3">
          <label className="text-xs text-gray-500">Country
            <select value={data.country.code} disabled={busy} className={input}
              onChange={(e) => { const c = data.countries.find((x) => x.code === e.target.value); if (window.confirm(`Change the country to ${c.name}? The owner then sees the plans for ${c.name}. The store's own prices are shown in ${c.currency}; their numbers don't change.`)) send('put', '/country', { country: c.code }); }}>
              {data.countries.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.currency})</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm pb-2"><input type="checkbox" checked={data.country.arabic} disabled={busy} onChange={(e) => send('put', '/country', { arabicEnabled: e.target.checked })} />Arabic can be chosen in the panel</label>
        </div>
        {data.clockDiffers && <p className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">This server's clock, phone numbers and tax follow another country. Set STORE_COUNTRY={data.country.code} in its .env and restart it, so reports and due dates use local time, and phones and the tax on bills are the country's own. For a new store only: it moves where old days begin and end, and customers saved with the old numbers can't sign in.</p>}
      </section>

      {keys && hook && <IntegrationCard provider="platform_razorpay" view={keys} onSaved={loadKeys} extra={
        <div className="text-sm text-gray-500 space-y-1">
          <p>Your own Razorpay account: the owner's renewals are paid into it. The owner never sees these keys, and they are not used for the store's customers.</p>
          {data.forAllStores && <p className="text-gray-700">These keys and this one webhook take the subscription payments of <b>all your stores</b>, also new ones. Nothing has to be entered in a store.</p>}
          <WebhookAddress url={hook.webhookUrl} usual={hook.webhookUrlUsual || hook.webhookUrl} onSaved={setHook} />
        </div>
      } />}

      {data.centralPay && (
        <section className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="font-semibold text-gray-800 mb-1">Online payment</h3>
          <p className={`text-sm ${data.canPayOnline ? 'text-gray-600' : 'text-red-700'}`}>{data.canPayOnline ? 'The owner can renew online. The money goes to NClean’s own Razorpay account; there is nothing to set up here.' : 'The owner can’t pay online yet. Enter your Razorpay keys once in NClean’s own Super Admin, under Store subscription: they work for every store.'}</p>
        </section>
      )}

      <section className="bg-white rounded-xl shadow-sm p-5 overflow-x-auto">
        <h3 className="font-semibold text-gray-800 mb-2">Payments</h3>
        {data.payments.length === 0 ? <p className="text-sm text-gray-400">No payments yet.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500 border-b"><th className="py-2 pr-4">Paid on</th><th className="py-2 pr-4">Plan</th><th className="py-2 pr-4">Amount</th><th className="py-2 pr-4">How</th><th className="py-2 pr-4">Period</th><th className="py-2">Reference / note</th></tr></thead>
            <tbody>{data.payments.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">{new Date(p.paidAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td className="py-2 pr-4">{p.label}</td><td className="py-2 pr-4">{money(p)}{p.tax > 0 && <span className="block text-xs text-gray-500">incl. {amount(p.tax, p.symbol)} tax</span>}</td><td className="py-2 pr-4">{p.source === 'manual' ? 'Recorded by you' : 'Razorpay'}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{day(p.from)} – {day(p.to)}</td><td className="py-2 break-all">{[p.reference, p.note].filter(Boolean).join(' · ') || '—'}</td>
              </tr>))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
