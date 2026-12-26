import { useEffect, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { Link, useNavigate } from 'react-router-dom';
import { HiOutlineDuplicate, HiOutlinePlus, HiOutlineTrash } from 'react-icons/hi';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { IconButton } from './Fields';
import { dark, day, fail, input, plain, useWebsite } from './shared';

const START = { global: '/', uae: '/uae/', 'uae-ar': '/uae/ar/' };
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
export const State = ({ p }) => { const [text, tone] = !p.published ? ['Not published', 'bg-gray-100 text-gray-700'] : p.changed ? ['Live, with unpublished changes', 'bg-amber-100 text-amber-800'] : ['Live', 'bg-green-100 text-green-700']; return <span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${tone}`}>{text}</span>; };

function NewPage({ kind, site, from, pages, close }) {
  const navigate = useNavigate(); const { schema } = useWebsite(); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ title: from ? `${from.title} (copy)` : '', site: from?.site || site, path: '', copyFrom: from?.id || '' });
  const base = START[f.site] + (kind === 'post' ? 'blog/' : ''); const path = f.path || slug(f.title);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await superApi.post('/website/pages', { kind, site: f.site, title: f.title, path: `${base}${path}`, copyFrom: f.copyFrom || undefined }); toast.success(r.message); navigate(`/superadmin/website/pages/${r.data.id}`); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <form onSubmit={save} className="bg-white rounded-xl shadow-sm p-5 grid md:grid-cols-2 gap-4">
      <label className="text-xs text-gray-500">{kind === 'post' ? 'Title of the article' : 'Name of the page'}<input autoFocus required dir="auto" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={input} /></label>
      <label className="text-xs text-gray-500">Site<select value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })} className={input}>{Object.entries(schema.sites).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></label>
      <label className="text-xs text-gray-500">Address, in English letters<span className="mt-1 flex border rounded-lg overflow-hidden" dir="ltr"><span className="px-3 py-2 bg-gray-50 text-sm text-gray-500">{base}</span><input required value={path} onChange={(e) => setF({ ...f, path: e.target.value.toLowerCase().replace(/[^a-z0-9-/]/g, '-') })} className="flex-1 min-w-0 px-3 py-2 text-sm text-gray-800 outline-none" /></span></label>
      <label className="text-xs text-gray-500">Start from<select value={f.copyFrom} onChange={(e) => setF({ ...f, copyFrom: e.target.value })} className={input}><option value="">An empty {kind === 'post' ? 'article' : 'page'}</option>{pages.filter((p) => p.site === f.site || p.id === f.copyFrom).map((p) => <option key={p.id} value={p.id}>A copy of: {p.title}</option>)}</select></label>
      <div className="md:col-span-2 flex gap-2"><button type="submit" disabled={busy || !path} className={dark}>Make it</button><button type="button" onClick={close} className={plain}>Cancel</button></div>
    </form>
  );
}

/** Super Admin → Website → Pages, and → Blog */
export default function PagesPage({ kind }) {
  const { schema, url } = useWebsite(); const [all, setAll] = useState(null); const [site, setSite] = useState('global'); const [making, setMaking] = useState(null);
  const load = () => superApi.get('/website/pages').then((r) => setAll(r.data)).catch(fail);
  useEffect(() => { load(); }, []);
  const mine = (all || []).filter((p) => p.kind === kind); const list = mine.filter((p) => p.site === site);
  const remove = async (p) => { if (!await ask({ title: `Delete “${p.title}” for good?`, text: p.published ? 'It is on the website now; its address will stop working.' : 'This can\'t be undone.', action: 'Delete', danger: 'delete' })) return; try { const r = await superApi.delete(`/website/pages/${p.id}`); toast.success(r.message); load(); } catch (err) { fail(err); } };
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-2xl font-bold text-gray-800">{kind === 'post' ? 'Blog' : 'Website pages'}</h2><p className="text-sm text-gray-500">{kind === 'post' ? 'Articles bring people from Google. Each has its own title, description and keywords.' : 'Open a page to change its blocks, texts and Google details.'} <a href={url} target="_blank" rel="noopener noreferrer" className="underline">Open the website</a></p></div>
        <button type="button" onClick={() => setMaking({})} className={dark}><HiOutlinePlus className="w-4 h-4" />{kind === 'post' ? 'New article' : 'New page'}</button>
      </div>
      {making && <NewPage key={making.id || 'new'} kind={kind} site={site} from={making.id ? making : null} pages={mine} close={() => setMaking(null)} />}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Site">{Object.entries(schema.sites).map(([k, s]) => <button key={k} type="button" aria-pressed={site === k} onClick={() => setSite(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${site === k ? 'bg-slate-800 text-white' : 'bg-white border text-gray-700'}`}>{s.label}</button>)}</div>
      <section className="bg-white rounded-xl shadow-sm overflow-x-auto">
        {!all ? <p className="p-6 text-gray-400">Loading…</p> : !list.length ? <p className="p-6 text-sm text-gray-500">Nothing here yet.</p> : (
          <table className="w-full text-sm [&_th]:text-left">
            <thead><tr className="text-left text-xs text-gray-500 border-b"><th className="py-3 px-5 font-medium">{kind === 'post' ? 'Article' : 'Page'}</th><th className="py-3 pr-4 font-medium">On the website</th><th className="py-3 pr-4 font-medium">Changed</th><th className="py-3 pr-5"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="py-3 px-5"><Link to={`/superadmin/website/pages/${p.id}`} className="font-medium text-gray-800 underline underline-offset-4 decoration-gray-300 hover:decoration-gray-800" dir="auto">{p.title}</Link><span className="block text-xs text-gray-500 mt-0.5" dir="ltr">{p.path}{p.category && ` · ${p.category}`}</span></td>
                <td className="py-3 pr-4"><State p={p} /></td><td className="py-3 pr-4 text-gray-600 whitespace-nowrap">{day(p.updatedAt)}</td>
                <td className="py-3 pr-4 whitespace-nowrap text-right"><IconButton label={`Copy ${p.title}`} icon={HiOutlineDuplicate} onClick={() => { setMaking(p); window.scrollTo(0, 0); }} />{!p.locked && <IconButton label={`Delete ${p.title}`} icon={HiOutlineTrash} danger onClick={() => remove(p)} />}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
