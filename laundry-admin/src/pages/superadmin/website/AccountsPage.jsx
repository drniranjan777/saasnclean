import { useEffect, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { dark, day, fail, input, plain } from './shared';

const PLAN = { monthly: 'Monthly plan', yearly: 'Yearly plan', talk: 'Wants to talk' };
function Account({ a, put }) {
  const [open, setOpen] = useState(false); const [code, setCode] = useState(a.companyCode); const [note, setNote] = useState(a.note); const [busy, setBusy] = useState(false);
  const send = async (body) => { setBusy(true); try { const r = await superApi.patch(`/website/accounts/${a.id}`, body); put(r.data); toast.success(r.message); } catch (err) { fail(err); } finally { setBusy(false); } };
  const ended = new Date(a.trialEndsAt) < new Date();
  return (
    <li className="px-5 py-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left grid sm:grid-cols-[1.5fr_1.3fr_1fr_auto] gap-x-4 gap-y-1 text-sm">
        <span className="min-w-0"><span className="block font-medium text-gray-800 truncate" dir="auto">{a.laundry}</span><span className="block text-gray-500 truncate" dir="auto">{a.name}</span></span>
        <span className="min-w-0 text-gray-600"><span className="block truncate">{a.email}</span><span className="block" dir="ltr">{a.phone}</span></span>
        <span className="text-gray-600">{[a.region, a.countryName].filter(Boolean).join(', ')}<span className="block text-gray-500">Signed up {day(a.signedUpAt)}</span></span>
        <span className="flex flex-wrap gap-1 content-start sm:justify-end sm:w-44">{a.planAsked && <span className="px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800">{PLAN[a.planAsked]}</span>}<span className={`px-2 py-1 rounded-full text-xs font-medium ${!a.isActive ? 'bg-red-100 text-red-700' : a.companyCode ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>{!a.isActive ? 'Blocked' : a.companyCode ? `Store ${a.companyCode}` : ended ? 'Trial ended' : `Trial until ${day(a.trialEndsAt)}`}</span></span>
      </button>
      {open && (
        <div className="mt-4 grid md:grid-cols-2 gap-4">
          <div><label className="text-xs text-gray-500">Company Code, once their real store is made<input dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} className={input} /></label><p className="mt-1 text-xs text-gray-500">The website then opens this store instead of the trial.</p><button type="button" disabled={busy || code === a.companyCode} onClick={() => send({ companyCode: code })} className={`${dark} mt-2`}>Save code</button></div>
          <div><label className="text-xs text-gray-500">Your note (the customer never sees it)<textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label><button type="button" disabled={busy || note === a.note} onClick={() => send({ note })} className={`${plain} mt-2`}>Save note</button></div>
          <p className="md:col-span-2 text-sm text-gray-600">{a.trialCode ? <>Trial store: <span dir="ltr">{a.trialCode}</span>. </> : a.orders ? `${a.orders} trial orders. ` : 'Trial store not opened yet. '}Last sign-in: {a.lastLoginAt ? day(a.lastLoginAt) : 'never'}.{a.planAskedAt && ` Asked for a plan on ${day(a.planAskedAt)}.`}</p>
          <div className="md:col-span-2 flex flex-wrap gap-2"><a className={plain} href={`mailto:${a.email}`}>Send an email</a><a className={plain} href={`https://wa.me/${a.phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a><button type="button" disabled={busy} onClick={() => send({ addDays: 7 })} className={plain}>Give 7 more days</button><button type="button" disabled={busy} onClick={async () => (!a.isActive || await ask({ title: `Block ${a.email}?`, text: 'They are signed out and can\'t sign in.', action: 'Block', danger: true })) && send({ isActive: !a.isActive })} className={`${plain} ${a.isActive ? 'text-red-700' : ''}`}>{a.isActive ? 'Block' : 'Unblock'}</button></div>
        </div>
      )}
    </li>
  );
}

/** Super Admin → Website → Trial sign-ups */
export default function AccountsPage() {
  const [data, setData] = useState(null); const [search, setSearch] = useState(''); const [page, setPage] = useState(1);
  useEffect(() => { let gone = false; const t = setTimeout(() => superApi.get('/website/accounts', { params: { search, page } }).then((r) => !gone && setData(r.data)).catch(fail), search ? 300 : 0); return () => { gone = true; clearTimeout(t); }; }, [search, page]);
  const put = (a) => setData((d) => ({ ...d, accounts: d.accounts.map((x) => (x.id === a.id ? a : x)) }));
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold text-gray-800">Trial sign-ups</h2><p className="text-sm text-gray-500">Laundries that started a free trial on the website{data && !search ? `: ${data.total}` : ''}.</p></div><label className="text-xs text-gray-500 w-full sm:w-72">Find by name, email, phone or code<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={input} /></label></div>
      <section className="bg-white rounded-xl shadow-sm">{!data ? <p className="p-6 text-gray-400">Loading…</p> : !data.accounts.length ? <p className="p-6 text-sm text-gray-500">{search ? 'Nobody found.' : 'No sign-ups yet.'}</p> : <ul className="divide-y">{data.accounts.map((a) => <Account key={a.id} a={a} put={put} />)}</ul>}</section>
      {data?.pages > 1 && <div className="flex items-center gap-3 text-sm text-gray-600"><button type="button" className={plain} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>Page {page} of {data.pages}<button type="button" className={plain} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Older</button></div>}
    </div>
  );
}
