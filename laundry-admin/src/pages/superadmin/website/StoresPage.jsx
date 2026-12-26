import { useCallback, useEffect, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import superApi, { openStore } from '../../../api/superadmin';
import { AddMonths, lastDay, storesText, StoresAllowed, UsageCounts } from '../StoreAccountControls';
import { dark, day, fail, input, plain, useUnsaved } from './shared';

const STATE = { on: ['Running', 'bg-green-100 text-green-700'], starting: ['Starting', 'bg-amber-100 text-amber-800'], making: ['Being made', 'bg-amber-100 text-amber-800'], failed: ['Not made', 'bg-red-100 text-red-700'], off: ['Switched off', 'bg-gray-100 text-gray-600'] };
const codeFrom = (name) => { const c = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20); return /^T.{8}$/.test(c) ? c.slice(0, 8) : c; };
const digits = (v) => String(v || '').replace(/\D/g, '');
const message = (d, login) => `Your NClean store is ready.\n\nSign in: ${login}?code=${d.code}\nCompany Code: ${d.code}\nEmail: ${d.email}\nPassword: ${d.password}\n\nEvery sign-in asks for these three. The same details work in the owner app. Please keep them private.`;

/** What to send to the owner. The password is shown only here, once. */
function LoginDetails({ d, login, state, phone, close }) {
  const text = message(d, login); const making = state === 'making' || state === 'starting' || !state;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast.success('Copied'), () => toast.error('Could not copy. Select the text and copy it.'));
  const done = async () => await ask({ title: 'Have you sent or saved the password?', text: 'It can’t be shown again.', action: 'Yes, close', cancel: 'Go back' }) && close();
  return (
    <section className="bg-white rounded-xl shadow-sm p-5 text-sm border-2 border-green-600">
      <h3 className="text-lg font-semibold text-gray-800">Login details for {d.code}</h3>
      <p className={`mt-1 ${state === 'failed' ? 'text-red-700' : 'text-gray-600'}`} role="status">
        {state === 'failed' ? 'The store could not be made, so these details don’t work. Close this and create it again with the same Company Code.' : state === 'off' ? 'This store is switched off. Switch it on before the owner signs in.' : making ? 'The store is being made ready. This takes about half a minute. Wait before you send these.' : 'The store is ready. Send these to the owner now: the password is not shown again.'}
      </p>
      {state !== 'failed' && <pre className="mt-3 p-4 rounded-lg bg-gray-50 border whitespace-pre-wrap break-words font-sans text-gray-800">{text}</pre>}
      <div className="mt-3 flex flex-wrap gap-2">
        {state === 'on' && <><button type="button" className={dark} onClick={copy}>Copy</button>{phone && <a className={plain} href={`https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}<a className={plain} href={`mailto:${d.email}?subject=${encodeURIComponent('Your NClean store is ready')}&body=${encodeURIComponent(text)}`}>Email</a></>}
        <button type="button" className={plain} onClick={state === 'failed' ? close : done}>Close</button>
      </div>
    </section>
  );
}

const EMPTY = { laundry: '', code: '', country: 'IN', region: '', city: '', name: '', email: '', phone: '', supportPhone: '', supportEmail: '', allowed: '1' };
function CreateForm({ countries, demo, made, cancel }) {
  const [f, setF] = useState(() => {
    if (!demo) return EMPTY;
    const c = countries.find((x) => x.code === demo.country);
    return { ...EMPTY, laundry: demo.laundry, code: codeFrom(demo.laundry), country: c ? c.code : '', region: c?.regions ? demo.city : '', city: demo.city, name: demo.name, email: demo.email, phone: demo.phone };
  });
  const [typedCode, setTypedCode] = useState(false); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  useUnsaved(touched);
  const set = (more) => { setTouched(true); setF((v) => ({ ...v, ...more })); };
  const c = countries.find((x) => x.code === f.country);
  const field = (key, label, more = {}) => <label className="block text-xs text-gray-500">{label}<input required value={f[key]} onChange={(e) => set({ [key]: e.target.value })} className={input} {...more} /></label>;
  const send = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await superApi.post('/website/stores', { ...f, allowed: f.allowed === '' ? null : Number(f.allowed), demoId: demo?.id }); made(r.data, f.phone.startsWith('+') || !c ? f.phone : `+${c.dial}${digits(f.phone).replace(/^0/, '')}`); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} className="bg-white rounded-xl shadow-sm p-5 space-y-5">
      <div><h3 className="text-lg font-semibold text-gray-800">Create a store</h3><p className="text-sm text-gray-500">{demo ? 'Filled in from the demo request, which becomes Won.' : 'The store gets its own database, sample prices and a 7-day trial that starts today.'}</p></div>
      <fieldset className="grid sm:grid-cols-2 gap-4"><legend className="mb-2 text-sm font-semibold text-gray-700">Store</legend>
        {field('laundry', 'Store name', { maxLength: 120, onChange: (e) => set({ laundry: e.target.value, ...(!typedCode && { code: codeFrom(e.target.value) }) }) })}
        <label className="block text-xs text-gray-500">Company Code<input required minLength={3} maxLength={20} pattern="[A-Za-z0-9]+" title="3 to 20 letters and digits" value={f.code} onChange={(e) => { setTypedCode(true); set({ code: e.target.value.toUpperCase() }); }} className={input} autoComplete="off" /><span className="block mt-1">The owner signs in with it. It can’t be changed later.</span></label>
        <label className="block text-xs text-gray-500">Country<select required value={f.country} onChange={(e) => set({ country: e.target.value, region: '' })} className={input}><option value="" disabled>Choose</option>{countries.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select><span className="block mt-1">Decides the money, tax and clock. Choose it carefully.</span></label>
        {c?.regions ? <label className="block text-xs text-gray-500">Emirate<select required value={f.region} onChange={(e) => set({ region: e.target.value })} className={input}><option value="" disabled>Choose</option>{c.regions.map((x) => <option key={x}>{x}</option>)}</select></label> : field('city', 'City', { maxLength: 80 })}
        {field('allowed', 'Stores allowed (empty: no limit). You can change it later.', { type: 'number', min: 1, max: 500, step: 1, required: false })}
      </fieldset>
      <fieldset className="grid sm:grid-cols-3 gap-4"><legend className="mb-2 text-sm font-semibold text-gray-700">Owner</legend>
        {field('name', 'Name', { maxLength: 100, autoComplete: 'off' })}{field('email', 'Email, for signing in', { type: 'email', autoComplete: 'off' })}{field('phone', `Mobile number${c ? ` (+${c.dial})` : ''}`, { type: 'tel', autoComplete: 'off' })}
      </fieldset>
      <fieldset className="grid sm:grid-cols-2 gap-4"><legend className="mb-2 text-sm font-semibold text-gray-700">Contact shown to the store’s customers</legend>
        {field('supportPhone', 'Mobile number (empty: the owner’s)', { type: 'tel', required: false, autoComplete: 'off' })}{field('supportEmail', 'Email (empty: the owner’s)', { type: 'email', required: false, autoComplete: 'off' })}
      </fieldset>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={dark}>{busy ? 'Creating…' : 'Create store'}</button><button type="button" disabled={busy} onClick={cancel} className={plain}>Cancel</button></div>
    </form>
  );
}

const LEFT = { off: 'No end date', trial: 'Free trial', active: 'Paid', ended: 'Ended: locked' };
const timeText = (a) => (a.status === 'off' ? LEFT.off : a.locked ? `Ended ${lastDay(a.endsOn)}` : `${LEFT[a.status]} until ${lastDay(a.endsOn)}`);
const NO_SMS = { today: 0, month: 0, lastMonth: 0 };

function Store({ s, noSms, payReady, changed, showLogin, busyElsewhere, usage, changedAccount }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  const run = async (question, work) => { if (question && !await ask(question)) return; setBusy(true); try { await work(); changed(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const at = `/website/stores/${s.code}`; const [label, look] = STATE[s.state];
  const a = usage?.accounts[s.code]; const sms = usage?.sms[s.code] || NO_SMS;
  const account = async (body) => { setBusy(true); try { await superApi.post(`${at}/account`, body); toast.success('Saved'); await changedAccount(); return true; } catch (e) { fail(e); return false; } finally { setBusy(false); } };
  return (
    <li className="px-5 py-4 text-sm">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left grid sm:grid-cols-[1.4fr_1.4fr_auto] gap-x-4 gap-y-1">
        <span className="min-w-0"><span className="block font-medium text-gray-800 truncate" dir="auto">{s.name}</span><span className="block text-gray-500">{s.code}</span></span>
        <span className="min-w-0 text-gray-600"><span className="block truncate" dir="auto">{s.owner.name}</span><span className="block truncate" dir="ltr">{s.owner.email}</span></span>
        <span className="sm:text-right sm:w-28"><span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${look}`}>{label}</span><span className="block mt-1 text-xs text-gray-500">{day(s.madeAt)}</span></span>
        {a && <span className="sm:col-span-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-600"><span className={a.locked ? 'text-red-700 font-medium' : a.warn ? 'text-amber-800 font-medium' : ''}>{timeText(a)}{a.warn && !a.locked && ` (${a.daysLeft === 0 ? 'last day' : `${a.daysLeft} day${a.daysLeft === 1 ? '' : 's'} left`})`}</span><span>Stores: {storesText(a.stores)}</span><span>SMS this month: {sms.month.toLocaleString('en-IN')}</span></span>}
      </button>
      {open && (s.state === 'failed' ? <div className="mt-3 text-red-700"><p>This store could not be made. Create it again with the same Company Code.</p>{s.error && <p className="mt-1 text-xs text-gray-600 break-words">Reason: {s.error}</p>}</div> : s.state !== 'making' && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {s.state !== 'off' && <button type="button" className={dark} disabled={busy || busyElsewhere} title={busyElsewhere ? 'First close the login details above' : undefined} onClick={() => run(null, async () => openStore((await superApi.post(`${at}/open`)).data))}>Open its Super Admin</button>}
            <button type="button" className={plain} disabled={busy || busyElsewhere} title={busyElsewhere ? 'First close the login details above' : undefined} onClick={() => run({ title: `Make a new password for the owner of ${s.name}?`, text: 'The old one stops working at the next sign-in.', action: 'Make new password' }, async () => showLogin((await superApi.post(`${at}/password`)).data, s.owner.phone))}>New password for the owner</button>
            {s.state === 'off' ? <button type="button" className={plain} disabled={busy} onClick={() => run(null, () => superApi.patch(at, { active: true }))}>Switch on</button> : <button type="button" className={`${plain} text-red-700`} disabled={busy} onClick={() => run({ title: `Switch off ${s.name}?`, text: 'The panel, the owner app and its customer app stop working. Nothing is deleted.', action: 'Switch off', danger: true }, () => superApi.patch(at, { active: false }))}>Switch off</button>}
          </div>
          {a ? <div className="border rounded-xl p-4 space-y-5">
            {s.state === 'off' ? <p className="text-gray-600">Switch the store on to change its time or its stores.</p> : <><AddMonths account={a} months={usage.months} symbol={a.symbol} busy={busy} onAdd={(b) => account({ do: 'months', ...b })} /><StoresAllowed stores={a.stores} busy={busy} onSave={(allowed) => account({ do: 'limit', allowed })} /></>}
            <UsageCounts sms={sms} whatsapp={a.whatsapp} price={usage.prices[s.country === 'IN' ? 'IN' : 'abroad']} />
          </div> : usage && <p className="text-amber-800">The subscription of this store could not be read. Update the stores’ service (node prepare.js), then reload.</p>}
          <div className="text-gray-600"><p className="font-medium text-gray-700">Still to do in its Super Admin</p><ul className="list-disc pl-5"><li>Store subscription: check the prices of the two plans, before the 7-day trial ends.</li></ul></div>
          <p className={payReady ? 'text-gray-600' : 'text-red-700'}>{payReady ? 'The owner can pay you for the plan online already, into your own Razorpay account.' : 'The owner can’t pay you online yet: enter your Razorpay keys once, under Store subscription in the menu on the left. They work for every store.'}</p>
          <p className={noSms ? 'text-red-700' : 'text-gray-600'}>{noSms ? 'Login codes can’t be sent yet: no SMS provider for its country is switched on in your OTP & SMS page.' : 'Login codes by SMS work already, through your own SMS provider.'}</p>
          <p className="text-gray-600">The owner adds the store’s Razorpay or other payment keys in the panel, under Settings → Online payments.</p>
          <p className="text-gray-500 break-all">Address for its customer app: <span dir="ltr">{s.apiUrl}</span></p>
        </div>
      ))}
    </li>
  );
}

/** What is sent through our own SMS and email accounts, for all stores together, and what an SMS costs us */
function AllUsage({ usage, stores, saved }) {
  const [p, setP] = useState(null); const [busy, setBusy] = useState(false);
  const shown = p || { IN: usage.prices.IN ?? '', abroad: usage.prices.abroad ?? '' };
  const listed = new Set(stores.map((s) => s.code));
  const abroad = new Set(stores.filter((s) => s.country !== 'IN').map((s) => s.code));
  const rows = [...stores.map((s) => [s.code, s.name, usage.sms[s.code] || NO_SMS]), ...Object.entries(usage.sms).filter(([c]) => !listed.has(c)).map(([c, n]) => [c, c, n]), ['', 'This server’s own store', usage.own]];
  const sum = (k) => rows.reduce((n, r) => n + r[2][k], 0);
  // A store that is not in the list above may be abroad: its cost is counted at India's price
  const cost = (k) => (rows.some(([c, , n]) => n[k] && usage.prices[abroad.has(c) ? 'abroad' : 'IN'] === null) ? null : rows.reduce((n, [c, , r]) => n + r[k] * (usage.prices[abroad.has(c) ? 'abroad' : 'IN'] || 0), 0));
  const money = (n) => (n === null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  const save = async () => { setBusy(true); try { await superApi.put('/website/stores/prices', shown); toast.success('Prices saved'); setP(null); await saved(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const field = (k, label) => <label className="text-xs text-gray-500 w-44">{label}<input type="number" min="0" max="100" step="0.0001" value={shown[k]} onChange={(e) => setP({ ...shown, [k]: e.target.value })} className={input} /></label>;
  return (
    <section className="bg-white rounded-xl shadow-sm p-5 text-sm space-y-4">
      <div><h3 className="text-lg font-semibold text-gray-800">SMS and email sent</h3><p className="text-gray-500">Login codes sent through your own SMS account, by calendar month (India). Compare the cost with your provider’s bill.</p></div>
      <div className="overflow-x-auto"><table className="w-full">
        <thead><tr className="text-left text-xs text-gray-500 border-b"><th className="py-2 pr-4 font-medium text-left">Store</th><th className="py-2 pr-4 font-medium text-right">Today</th><th className="py-2 pr-4 font-medium text-right">This month</th><th className="py-2 font-medium text-right">Last month</th></tr></thead>
        <tbody>{rows.map(([c, name, n]) => <tr key={c || 'own'} className="border-b"><td className="py-2 pr-4">{name}{c && c !== name && <span className="ml-2 text-gray-500">{c}</span>}</td>{['today', 'month', 'lastMonth'].map((k) => <td key={k} className="py-2 pr-4 last:pr-0 text-right tabular-nums">{n[k].toLocaleString('en-IN')}</td>)}</tr>)}</tbody>
        <tfoot><tr className="font-semibold text-gray-800"><td className="py-2 pr-4">All SMS</td>{['today', 'month', 'lastMonth'].map((k) => <td key={k} className="py-2 pr-4 last:pr-0 text-right tabular-nums">{sum(k).toLocaleString('en-IN')}</td>)}</tr><tr className="text-gray-600"><td className="pb-2 pr-4">Cost, about</td>{['today', 'month', 'lastMonth'].map((k) => <td key={k} className="pb-2 pr-4 last:pr-0 text-right tabular-nums">{money(cost(k))}</td>)}</tr></tfoot>
      </table></div>
      <div className="flex flex-wrap items-end gap-3">{field('IN', 'Price of one SMS in India (₹)')}{field('abroad', 'Price of one SMS abroad (₹)')}<button type="button" className={plain} disabled={busy || !p} onClick={save}>Save prices</button></div>
      <p className="text-gray-600">Email codes from your own website: <b>{usage.emails.today}</b> today, <b>{usage.emails.month}</b> this month, <b>{usage.emails.lastMonth}</b> last month. Stores send no emails.</p>
    </section>
  );
}

/** Super Admin → Website → Stores: make a paying laundry's store and see all of them */
export default function StoresPage() {
  const demo = useLocation().state?.demo; const navigate = useNavigate();
  const [data, setData] = useState(null); const [down, setDown] = useState(''); const [creating, setCreating] = useState(!!demo); const [login, setLogin] = useState(null);
  const load = useCallback(() => superApi.get('/website/stores').then((r) => { setData(r.data); setDown(''); }).catch((e) => setDown(e.message || 'No answer')), []);
  useEffect(() => { load(); }, [load]);
  const [usage, setUsage] = useState(null); const count = data?.stores?.filter((s) => s.state !== 'making').length;
  const loadUsage = useCallback(() => superApi.get('/website/stores/usage').then((r) => setUsage(r.data)).catch(fail), []);
  useEffect(() => { if (count !== undefined) loadUsage(); }, [count, loadUsage]); // again when a store is ready
  const waiting = data?.stores?.some((s) => ['making', 'starting'].includes(s.state));
  useEffect(() => { if (!waiting) return undefined; const t = setTimeout(load, 2500); return () => clearTimeout(t); }, [data, waiting, load]);
  useUnsaved(!!login);
  const closeForm = () => { setCreating(false); if (demo) navigate('.', { replace: true, state: null }); };
  const show = (d, phone) => { setLogin({ ...d, phone }); closeForm(); load(); };
  const low = data?.freeMb < 500;

  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold text-gray-800">Stores</h2><p className="text-sm text-gray-500">The stores of your customers made here. Each has its own database and always runs.</p></div>{data?.ready && !creating && !login && <button type="button" className={dark} onClick={() => setCreating(true)}>Create store</button>}</div>
      {down && <p className="text-sm text-red-700" role="alert">{down} <button type="button" className="underline" onClick={load}>Try again</button></p>}
      {data?.ready && <p className={`text-sm ${low ? 'bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 text-amber-900' : 'text-gray-500'}`}>{low && 'The server is short of memory. Get more before you add a store. '}Free memory on the server: {(data.freeMb / 1024).toFixed(1)} GB. A store needs about 0.15 GB.</p>}
      {login && <LoginDetails d={login} login={data.login} phone={login.phone} state={data.stores.find((s) => s.code === login.code)?.state} close={() => setLogin(null)} />}
      {creating && data?.ready && <CreateForm key={demo?.id || 'new'} countries={data.countries} demo={demo} made={show} cancel={closeForm} />}
      <section className="bg-white rounded-xl shadow-sm">{!data ? !down && <p className="p-6 text-gray-400">Loading…</p> : !data.ready ? <p className="p-6 text-sm text-gray-600">Not set up on this server yet. Follow “Create store” in deploy/ncleanpos.com/STEPS.md.</p> : !data.stores.length ? <p className="p-6 text-sm text-gray-500">No stores made here yet.</p> : <ul className="divide-y">{data.stores.map((s) => <Store key={s.code} s={s} noSms={!!data.noSms?.includes(s.country)} payReady={!!data.payReady} changed={load} showLogin={show} busyElsewhere={!!login} usage={usage} changedAccount={loadUsage} />)}</ul>}</section>
      {usage && <AllUsage usage={usage} stores={data?.stores || []} saved={loadUsage} />}
      <p className="text-xs text-gray-500">Stores set up by hand on the server, like NClean, are not in the list above: open their own Super Admin → Store subscription for their time and stores.</p>
    </div>
  );
}
