import { useCallback, useEffect, useRef, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { dark, day, fail, input, plain, useWebsite } from './shared';

const STATUS = { new: ['New', 'bg-amber-100 text-amber-800'], called: ['Called', 'bg-blue-100 text-blue-700'], demo: ['Demo done', 'bg-violet-100 text-violet-700'], won: ['Won', 'bg-green-100 text-green-700'], lost: ['Lost', 'bg-gray-100 text-gray-600'] };
const COUNTRY = { IN: 'India', AE: 'UAE' };
const when = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** The store shown in a demo: open it signed in, or make it anew with fresh sample orders */
function DemoStore() {
  const [s, setS] = useState(null); const [country, setCountry] = useState(''); const [busy, setBusy] = useState(false); const [down, setDown] = useState(''); const [shown, setShown] = useState(false);
  const load = useCallback(() => superApi.get('/website/demo-store').then((r) => { setS(r.data); setDown(''); }).catch((e) => setDown(e.message || 'No answer')), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!s?.making) return undefined; const t = setTimeout(load, 2000); return () => clearTimeout(t); }, [s, load]);
  const wasMaking = useRef(false);
  useEffect(() => { if (wasMaking.current && s && !s.making) { if (s.failed) toast.error('The demo store could not be made. Please try again.', { duration: 6000 }); else toast.success('The demo store is ready'); } wasMaking.current = !!s?.making; }, [s]);
  const at = country || s?.country || 'IN';
  const reset = async () => {
    if (s.made && !await ask({ title: 'Reset the demo store?', text: 'Everything in it is replaced by fresh sample orders. It can’t be used for about a minute.', action: 'Reset', danger: true })) return;
    setBusy(true);
    try { setS((await superApi.post('/website/demo-store/reset', { country: at })).data); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const open = async () => {
    const tab = window.open('', '_blank'); // now, during the click: a later one is blocked as a pop-up
    setBusy(true);
    try { const { url } = (await superApi.post('/website/demo-store/open')).data; if (tab) { tab.opener = null; tab.location.replace(url); } else window.location.assign(url); } catch (e) { tab?.close(); fail(e); } finally { setBusy(false); }
  };

  return (
    <section className="bg-white rounded-xl shadow-sm p-5 text-sm">
      <h3 className="font-semibold text-gray-800">Your demo store</h3><p className="mt-1 text-gray-600">For calls, only yours. Visitors of the website see stores of their own, where nothing can be changed.</p>
      {down && <p className="mt-1 text-red-700" role="alert">{down} <button type="button" className="underline" onClick={load}>Try again</button></p>}
      {!s ? !down && <p className="mt-1 text-gray-400">Loading…</p> : !s.ready ? (
        <p className="mt-1 text-gray-600">Not set up on this server yet. Follow “Demo store” in deploy/ncleanpos.com/STEPS.md.</p>
      ) : (
        <>
          <p className="mt-1 text-gray-600" role="status">
            {s.making ? 'Making the store with fresh sample orders. This takes about a minute…' : s.made ? `${COUNTRY[s.country]} store. Sample orders made on ${when(s.madeAt)}. Reset it on the day of a demo, so the orders are today’s.` : s.failed ? 'The store could not be made. Please try again.' : 'Make the store you show to customers, filled with sample orders.'}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            {s.made && !s.making && <button type="button" className={dark} disabled={busy} onClick={open}>Open demo store</button>}
            <label className="text-xs text-gray-500">Country<select className={`${input} w-28`} value={at} disabled={s.making} onChange={(e) => setCountry(e.target.value)}>{Object.entries(COUNTRY).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
            <button type="button" className={s.made ? plain : dark} disabled={busy || s.making} onClick={reset}>{s.made ? 'Reset demo' : 'Make demo store'}</button>
          </div>
          {s.made && (
            <div className="mt-4 pt-3 border-t text-gray-600">
              <p>To show the owner app on your phone, sign in with:</p>
              <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1"><span>Company Code <strong className="text-gray-800">{s.code}</strong></span><span>Email <strong className="text-gray-800">{s.email}</strong></span><span>Password <strong className="text-gray-800">{shown ? s.password : '••••••••'}</strong> <button type="button" className="underline" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button></span></p>
              <p className="mt-1 text-xs text-gray-500">These stay the same after a reset.</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Demo({ d, changed }) {
  const [open, setOpen] = useState(false); const [note, setNote] = useState(d.note); const [busy, setBusy] = useState(false);
  const run = async (work) => { setBusy(true); try { const r = await work(); toast.success(r.message); changed(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const send = (body) => run(() => superApi.patch(`/website/demos/${d.id}`, body));
  const digits = d.phone.replace(/\D/g, '');
  return (
    <li className="px-5 py-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left grid sm:grid-cols-[1.4fr_1.2fr_1.2fr_auto] gap-x-4 gap-y-1 text-sm">
        <span className="min-w-0"><span className="block font-medium text-gray-800 truncate" dir="auto">{d.laundry}</span><span className="block text-gray-500 truncate" dir="auto">{d.name}</span></span>
        <span className="min-w-0 text-gray-600"><span className="block" dir="ltr">{d.phone}</span>{d.email && <span className="block truncate" dir="ltr">{d.email}</span>}<span className="block truncate" dir="auto">{d.city}, {d.countryName}</span></span>
        <span className="text-gray-600"><span className={d.starts === 'now' ? 'font-medium text-green-700' : ''}>{d.startsText}</span><span className="block text-gray-500">{d.stores}, {d.orders.charAt(0).toLowerCase() + d.orders.slice(1)}</span></span>
        <span className="sm:text-right sm:w-28"><span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span><span className="block mt-1 text-xs text-gray-500">{when(d.askedAt)}</span></span>
      </button>
      {open && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2"><a className={dark} href={`tel:${d.phone}`}>Call</a><a className={plain} href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>{d.email && <a className={plain} href={`mailto:${d.email}`}>Email</a>}<Link className={plain} to="/superadmin/website/stores" state={{ demo: d }}>Create store</Link>{d.language === 'ar' && <span className="self-center text-sm text-gray-500">Wrote from the Arabic website</span>}</div>
          <p className="text-sm text-gray-600">{d.opens ? `Opened the demo ${d.opens === 1 ? 'once' : `${d.opens} times`}, last on ${when(d.openedAt)}.` : 'Has not opened the demo store yet.'}{d.email && ' The email is confirmed with a code.'}</p>
          <div role="group" aria-label="Step"><p className="text-xs text-gray-500 mb-1">Step{d.status !== 'new' && ` (since ${day(d.statusAt)})`}</p><div className="flex flex-wrap gap-2">{Object.entries(STATUS).map(([k, [label]]) => <button key={k} type="button" disabled={busy || d.status === k} aria-pressed={d.status === k} onClick={() => send({ status: k })} className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${d.status === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label}</button>)}</div></div>
          <div><label className="text-xs text-gray-500">Your note (the customer never sees it)<textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label><div className="mt-2 flex flex-wrap justify-between gap-2"><button type="button" disabled={busy || note === d.note} onClick={() => send({ note })} className={plain}>Save note</button><button type="button" disabled={busy} onClick={async () => await ask({ title: `Delete the request of ${d.laundry}?`, text: 'This can\'t be undone.', action: 'Delete', danger: 'delete' }) && run(() => superApi.delete(`/website/demos/${d.id}`))} className={`${plain} text-red-700`}>Delete</button></div></div>
        </div>
      )}
    </li>
  );
}

/** Super Admin → Website → Demo requests */
export default function DemosPage() {
  const { emailReady, settings } = useWebsite();
  const [data, setData] = useState(null); const [search, setSearch] = useState(''); const [status, setStatus] = useState('new'); const [page, setPage] = useState(1); const [turn, setTurn] = useState(0);
  useEffect(() => { let gone = false; const t = setTimeout(() => superApi.get('/website/demos', { params: { search, status, page } }).then((r) => { if (gone) return; if (r.data.page > r.data.pages) setPage(r.data.pages); else setData(r.data); }).catch(fail), search ? 300 : 0); return () => { gone = true; clearTimeout(t); }; }, [search, status, page, turn]);
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;
  const tabs = [...Object.entries(STATUS).map(([k, [label]]) => [k, label, data?.counts[k]]), ['', 'All', data && total]];
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold text-gray-800">Demo requests</h2><p className="text-sm text-gray-500">Laundries that confirmed their email to see the demo on the website. Call them the same day.</p></div><label className="text-xs text-gray-500 w-full sm:w-72">Find by name, laundry, phone, email or city<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={input} /></label></div>
      {!(emailReady && settings.contact.email) && <p className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 text-sm text-amber-900">{emailReady ? 'You get no email about a new request yet. Fill in the support email under Menus and contact.' : 'Nobody can see the demo yet: the email code can’t be sent. Set up email on the server first (SMTP2GO_API_KEY and SMTP_FROM).'}</p>}
      <DemoStore />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Step">{tabs.map(([k, label, n]) => <button key={label} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setPage(1); }} className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${status === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}{n !== undefined && n !== null && ` ${n}`}</button>)}</div>
      <section className="bg-white rounded-xl shadow-sm">{!data ? <p className="p-6 text-gray-400">Loading…</p> : !data.demos.length ? <p className="p-6 text-sm text-gray-500">{search ? 'Nobody found.' : status === 'new' ? 'No new requests.' : 'Nothing here yet.'}</p> : <ul className="divide-y">{data.demos.map((d) => <Demo key={d.id} d={d} changed={() => setTurn((n) => n + 1)} />)}</ul>}</section>
      {data?.pages > 1 && <div className="flex items-center gap-3 text-sm text-gray-600"><button type="button" className={plain} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>Page {page} of {data.pages}<button type="button" className={plain} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </div>
  );
}
