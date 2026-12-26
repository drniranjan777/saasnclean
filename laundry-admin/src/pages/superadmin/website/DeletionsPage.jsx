import { useEffect, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { dark, day, fail, input, plain, useWebsite } from './shared';

const STATUS = { new: ['New', 'bg-amber-100 text-amber-800'], checking: ['Checking', 'bg-blue-100 text-blue-700'], done: ['Deleted', 'bg-green-100 text-green-700'], refused: ['Refused', 'bg-gray-100 text-gray-600'] };

function Request({ d, changed }) {
  const [open, setOpen] = useState(false); const [note, setNote] = useState(d.note); const [busy, setBusy] = useState(false);
  const run = async (work) => { setBusy(true); try { const r = await work(); toast.success(r.message); changed(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const send = (body) => run(() => superApi.patch(`/website/deletions/${d.id}`, body));
  const step = async (k) => {
    if (k === 'done' && !await ask({ title: 'Is the data deleted?', text: 'This only marks the request as finished. It does not delete anything in the store: do that first.', action: 'Yes, mark as deleted' })) return;
    send({ status: k });
  };
  const late = d.dueAt && new Date(d.dueAt) < new Date();
  return (
    <li className="px-5 py-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left grid sm:grid-cols-[1.3fr_1.2fr_1.3fr_auto] gap-x-4 gap-y-1 text-sm">
        <span className="min-w-0"><span className="block font-medium text-gray-800 truncate" dir="auto">{d.name}</span><span className="block text-gray-500 truncate" dir="auto">{d.laundry}</span></span>
        <span className="min-w-0 text-gray-600"><span className="block" dir="ltr">{d.phone}</span>{d.email && <span className="block truncate" dir="ltr">{d.email}</span>}</span>
        <span className="min-w-0 text-gray-600"><span className="block" dir="auto">{d.app}</span><span className="block text-gray-500">{d.whatText}</span></span>
        <span className="sm:text-right sm:w-32"><span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span><span className={`block mt-1 text-xs ${late ? 'text-red-700 font-medium' : 'text-gray-500'}`}>{d.dueAt ? `${late ? 'Was due' : 'Due'} ${day(d.dueAt)}` : day(d.statusAt)}</span></span>
      </button>
      {open && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-gray-600">Asked on {day(d.askedAt)}, from {d.countryName}.{d.language === 'ar' && ' Wrote from an Arabic page.'}</p>
          {d.details && <p className="whitespace-pre-wrap text-gray-800" dir="auto">{d.details}</p>}
          <div className="flex flex-wrap gap-2"><a className={dark} href={`tel:${d.phone}`}>Call</a><a className={plain} href={`https://wa.me/${d.phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>{d.email && <a className={plain} href={`mailto:${d.email}`}>Email</a>}</div>
          <div role="group" aria-label="Step"><p className="text-xs text-gray-500 mb-1">Step{d.status !== 'new' && ` (since ${day(d.statusAt)})`}</p><div className="flex flex-wrap gap-2">{Object.entries(STATUS).map(([k, [label]]) => <button key={k} type="button" disabled={busy || d.status === k} aria-pressed={d.status === k} onClick={() => step(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${d.status === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label}</button>)}</div></div>
          <div><label className="text-xs text-gray-500">Your note (the customer never sees it)<textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label><div className="mt-2 flex flex-wrap justify-between gap-2"><button type="button" disabled={busy || note === d.note} onClick={() => send({ note })} className={plain}>Save note</button><button type="button" disabled={busy} onClick={async () => await ask({ title: `Remove the request of ${d.name} from this list?`, text: 'Only the request is removed, not the account. This can\'t be undone.', action: 'Remove', danger: 'delete' }) && run(() => superApi.delete(`/website/deletions/${d.id}`))} className={`${plain} text-red-700`}>Remove</button></div></div>
        </div>
      )}
    </li>
  );
}

/** Super Admin → Website → Account deletion */
export default function DeletionsPage() {
  const { emailReady, settings, url } = useWebsite();
  const [data, setData] = useState(null); const [search, setSearch] = useState(''); const [status, setStatus] = useState('new'); const [page, setPage] = useState(1); const [turn, setTurn] = useState(0);
  useEffect(() => { let gone = false; const t = setTimeout(() => superApi.get('/website/deletions', { params: { search, status, page } }).then((r) => { if (gone) return; if (r.data.page > r.data.pages) setPage(r.data.pages); else setData(r.data); }).catch(fail), search ? 300 : 0); return () => { gone = true; clearTimeout(t); }; }, [search, status, page, turn]);
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;
  const tabs = [...Object.entries(STATUS).map(([k, [label]]) => [k, label, data?.counts[k]]), ['', 'All', data && total]];
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold text-gray-800">Account deletion</h2><p className="text-sm text-gray-500">People who asked on <a className="underline" href={`${url}/delete-account`} target="_blank" rel="noopener noreferrer">the website</a> to delete their account. Change that page’s text under <Link className="underline" to="/superadmin/website/pages">Pages</Link>.</p></div><label className="text-xs text-gray-500 w-full sm:w-72">Find by name, laundry, phone, email or app<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={input} /></label></div>
      <p className="bg-white rounded-xl shadow-sm px-5 py-3 text-sm text-gray-600">Anyone can fill in the form, so first call the number of the account and check that its owner asked. Then delete the data in the store, and mark the request here. The page promises to delete within 30 days.</p>
      {!(emailReady && settings.contact.email) && <p className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 text-sm text-amber-900">You get no email about a new request yet, so look here often. {emailReady ? 'To get one, fill in the support email under Menus and contact.' : 'To get one, set up email on the server and fill in the support email under Menus and contact.'}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Step">{tabs.map(([k, label, n]) => <button key={label} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setPage(1); }} className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${status === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}{n !== undefined && n !== null && ` ${n}`}</button>)}</div>
      <section className="bg-white rounded-xl shadow-sm">{!data ? <p className="p-6 text-gray-400">Loading…</p> : !data.requests.length ? <p className="p-6 text-sm text-gray-500">{search ? 'Nobody found.' : status === 'new' ? 'No new requests.' : 'Nothing here yet.'}</p> : <ul className="divide-y">{data.requests.map((d) => <Request key={d.id} d={d} changed={() => setTurn((n) => n + 1)} />)}</ul>}</section>
      {data?.pages > 1 && <div className="flex items-center gap-3 text-sm text-gray-600"><button type="button" className={plain} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>Page {page} of {data.pages}<button type="button" className={plain} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </div>
  );
}
