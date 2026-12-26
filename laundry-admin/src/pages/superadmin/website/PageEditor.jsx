import { useEffect, useRef, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { Link, useParams } from 'react-router-dom';
import { HiOutlineArrowLeft, HiOutlineCheck, HiOutlineExclamation, HiOutlineExternalLink, HiOutlineEye, HiOutlineEyeOff, HiOutlinePlus } from 'react-icons/hi';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { emptyOf, Fields, IconButton, moved, newKey, Tools, withKeys } from './Fields';
import { State } from './PagesPage';
import { dark, day, fail, input, plain, useUnsaved, useWebsite } from './shared';

const opened = (page, schema) => { const top = page.kind === 'post' ? schema.post : schema.page; return { ...withKeys(top, page.draft), blocks: page.draft.blocks.map((b) => ({ ...withKeys(schema.blocks[b.type].fields, b), _k: newKey() })) }; };
const allText = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(allText).join(' ') : v && typeof v === 'object' ? Object.entries(v).filter(([k]) => !/^_k$|Href$|^type$|^image$/.test(k)).map(([, x]) => allText(x)).join(' ') : '');

/** What Google looks at first, checked while typing */
const seoChecks = (kind, doc) => {
  const { title, description, keywords, noindex } = doc.seo; const shown = doc.blocks.filter((b) => !b.hidden); const word = keywords.split(',')[0].trim().toLowerCase(); const has = (t) => t.toLowerCase().includes(word);
  const h1 = kind === 'post' ? doc.title : shown[0]?.heading || ''; const noAlt = shown.filter((b) => b.image && !b.alt).length;
  return [
    noindex && [false, 'This page is kept out of Google'],
    [title.length >= 30 && title.length <= 60, 'Meta title of 30 to 60 letters'],
    [description.length >= 70 && description.length <= 160, 'Meta description of 70 to 160 letters'],
    [!!word, 'Keywords, the most important one first'],
    ...(word ? [[has(title), `“${word}” is in the meta title`], [has(description), `“${word}” is in the meta description`], [has(h1), `“${word}” is in the main heading`], [has(allText(shown)), `“${word}” is in the text of the page`]] : []),
    noAlt > 0 && [false, `${noAlt} picture${noAlt > 1 ? 's have' : ' has'} no description`],
  ].filter(Boolean);
};

export default function PageEditor() {
  const { id } = useParams(); const { schema, url, samples } = useWebsite();
  const [page, setPage] = useState(null); const [doc, setDoc] = useState(null); const [meta, setMeta] = useState({}); const [dirty, setDirty] = useState(false); const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null); const [adding, setAdding] = useState(null); const [links, setLinks] = useState([]); const [others, setOthers] = useState([]); const latest = useRef(null);
  const show = (p) => { setPage(p); setDoc(opened(p, schema)); setMeta({ path: p.path, translationKey: p.translationKey, sortOrder: p.sortOrder }); setDirty(false); };
  useEffect(() => {
    superApi.get(`/website/pages/${id}`).then((r) => { show(r.data); setOpen(null); }).catch(fail);
    superApi.get('/website/pages').then((r) => { setLinks(r.data.filter((p) => p.published).map((p) => p.path)); setOthers(r.data); }).catch(() => {});
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useUnsaved(dirty);
  const save = async (quiet) => {
    if (!dirty) return page;
    const r = await superApi.put(`/website/pages/${id}`, { version: page.version, draft: doc, ...meta });
    // The open forms stay as they are: only the version and the state come from the server
    setPage(r.data); setMeta((m) => ({ ...m, path: r.data.path, translationKey: r.data.translationKey })); setDirty(false); if (!quiet) toast.success(r.message); return r.data;
  };
  const run = (fn) => async () => { if (latest.current) return; latest.current = true; setBusy(true); try { await fn(); } catch (err) { fail(err); } finally { latest.current = false; setBusy(false); } };
  const publish = run(async () => { await save(true); const r = await superApi.post(`/website/pages/${id}/publish`); setPage(r.data); toast.success('Published. The website shows it in a few seconds.'); });
  const step = (name, question) => async () => { if (await ask({ ...question, danger: true })) await run(async () => { const r = await superApi.post(`/website/pages/${id}/${name}`); show(r.data); toast.success(r.message); })(); };
  const preview = async () => {
    const tab = window.open('', '_blank'); if (tab) tab.opener = null; // opened by the click itself, or the browser blocks it
    await run(async () => { try { const p = await save(true); const fresh = p.previewPath ? p : (await superApi.get(`/website/pages/${id}`)).data; if (tab) tab.location.href = url + fresh.previewPath; else window.location.href = url + fresh.previewPath; } catch (e) { tab?.close(); throw e; } })();
  };
  useEffect(() => { const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); run(() => save())(); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); });
  if (!page || !doc) return <p className="text-gray-400 text-center py-12">Loading…</p>;

  const change = (next) => { setDoc(next); setDirty(true); }; const setBlocks = (blocks) => change({ ...doc, blocks });
  const changeMeta = (more) => { setMeta({ ...meta, ...more }); setDirty(true); };
  const add = (type, at) => { const def = schema.blocks[type]; const b = { ...withKeys(def.fields, { ...emptyOf({ type: 'group', fields: { ...schema.common, ...def.fields } }), ...samples[page.site][type] }), type, _k: newKey() }; const out = [...doc.blocks]; out.splice(at, 0, b); setBlocks(out); setAdding(null); setOpen(b._k); };
  const top = page.kind === 'post' ? schema.post : schema.page; const { seo: seoField, ...topFields } = top; const home = schema.sites[page.site]; const checks = seoChecks(page.kind, doc);
  const twin = others.filter((p) => p.id !== page.id && p.translationKey && p.translationKey === meta.translationKey && p.site !== page.site);
  const addBox = (at) => (adding === at ? (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <div className="flex items-center justify-between"><h4 className="text-sm font-semibold text-gray-700">Choose a block</h4><button type="button" onClick={() => setAdding(null)} className={plain}>Cancel</button></div>
      <div className="mt-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-2">{Object.entries(schema.blocks).filter(([, d]) => !d.only).map(([k, d]) => <button key={k} type="button" onClick={() => add(k, at)} className="text-left border rounded-lg px-3 py-2.5 text-sm text-gray-800 hover:border-slate-800 hover:bg-gray-50">{d.label}</button>)}</div>
      <p className="mt-3 text-xs text-gray-500">A block that this site already uses comes with its texts, ready to change.</p>
    </div>
  ) : <div className="flex justify-center"><button type="button" onClick={() => setAdding(at)} className="flex items-center gap-1 px-3 py-1 text-xs font-medium text-gray-500 rounded-lg hover:bg-white hover:text-gray-900"><HiOutlinePlus className="w-4 h-4" />Add a block here</button></div>);

  return (
    <div className="max-w-5xl pb-10">
      <datalist id="website-links">{links.map((l) => <option key={l} value={l} />)}</datalist>
      <Link to={page.kind === 'post' ? '/superadmin/website/blog' : '/superadmin/website/pages'} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900"><HiOutlineArrowLeft className="w-4 h-4" />{page.kind === 'post' ? 'Blog' : 'Website pages'}</Link>
      <div className="sticky -top-4 lg:-top-6 z-10 -mx-1 px-1 py-3 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h2 className="text-xl font-bold text-gray-800 truncate" dir="auto">{doc.title || 'No name'}</h2><p className="flex flex-wrap items-center gap-2 mt-1 text-xs text-gray-500"><State p={page} />{home.label}<span role="status">{dirty && 'Not saved yet'}</span></p></div>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={preview} disabled={busy} className={plain}><HiOutlineExternalLink className="w-4 h-4" />Preview</button><button type="button" onClick={run(() => save())} disabled={busy || !dirty} className={plain}>Save draft</button><button type="button" onClick={publish} disabled={busy || (!dirty && page.published && !page.changed)} className={dark}>Publish</button></div>
      </div>

      <div className="space-y-5 mt-2">
        <section className="bg-white rounded-xl shadow-sm p-5">
          <Fields fields={topFields} value={doc} onChange={change} />
          <div className="mt-4 grid md:grid-cols-2 gap-4">
            <label className="text-xs text-gray-500">Address{page.locked && ' (this page keeps its address)'}<input dir="ltr" disabled={page.locked} value={meta.path} onChange={(e) => changeMeta({ path: e.target.value })} className={`${input} disabled:bg-gray-50 disabled:text-gray-500`} /></label>
            {page.kind === 'page' ? null : <label className="text-xs text-gray-500">Place on the blog page (a lower number comes first)<input type="number" value={meta.sortOrder} onChange={(e) => changeMeta({ sortOrder: e.target.value })} className={input} /></label>}
            <label className="text-xs text-gray-500">Same page in other languages: give them the same word<input dir="ltr" value={meta.translationKey} onChange={(e) => changeMeta({ translationKey: e.target.value })} placeholder="e.g. home" className={input} />{twin.length > 0 && <span className="block mt-1">Linked with {twin.map((p) => p.path).join(' and ')}</span>}</label>
          </div>
          {!page.locked && page.published && meta.path !== page.path && <p className="mt-3 text-sm text-gray-600">People who open the old address {page.path} will be taken to the new one.</p>}
        </section>

        <section className="bg-white rounded-xl shadow-sm p-5" aria-labelledby="seo">
          <h3 id="seo" className="font-semibold text-gray-800">{seoField.label}</h3>
          <div className="mt-3 grid lg:grid-cols-[1.4fr_1fr] gap-6">
            <Fields fields={seoField.fields} value={doc.seo} onChange={(seo) => change({ ...doc, seo })} />
            <div>
              <p className="text-xs text-gray-500">How it can look on Google</p>
              <div className="mt-1 border rounded-lg p-4" dir={home.dir}><p className="text-xs text-gray-600 truncate" dir="ltr">{url.replace(/^https?:\/\//, '')}{meta.path === '/' ? '' : meta.path}</p><p className="mt-1 text-lg leading-snug text-[#1a0dab] line-clamp-2">{doc.seo.title || doc.title}</p><p className="mt-1 text-sm text-gray-600 line-clamp-3">{doc.seo.description || 'Write a meta description, or Google picks a piece of the page.'}</p></div>
              <ul className="mt-4 space-y-1.5 text-sm">{checks.map(([ok, text]) => <li key={text} className="flex gap-2 text-gray-700">{ok ? <HiOutlineCheck className="w-5 h-5 flex-shrink-0 text-green-700" aria-label="Good:" /> : <HiOutlineExclamation className="w-5 h-5 flex-shrink-0 text-amber-600" aria-label="To improve:" />}<span>{text}</span></li>)}</ul>
            </div>
          </div>
        </section>

        <div className="space-y-2">
          <h3 className="font-semibold text-gray-800">Blocks, from top to bottom</h3>
          {addBox(0)}
          {doc.blocks.map((b, i) => {
            const def = schema.blocks[b.type]; const on = open === b._k; const name = b.heading || b.title || b.alt || '';
            return (
              <div key={b._k} className="space-y-2">
                <section className={`bg-white rounded-xl shadow-sm ${b.hidden ? 'opacity-70' : ''}`}>
                  <div className="flex items-center gap-2 pl-5 pr-3">
                    <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : b._k)} className="flex-1 min-w-0 py-4 text-left"><span className="block text-sm font-semibold text-gray-800">{def.label}{b.hidden && ' (hidden)'}</span>{name && <span className="block text-sm text-gray-500 truncate" dir="auto">{name}</span>}</button>
                    <IconButton label={b.hidden ? `Show ${def.label}` : `Hide ${def.label}`} icon={b.hidden ? HiOutlineEyeOff : HiOutlineEye} onClick={() => setBlocks(doc.blocks.map((x) => (x === b ? { ...b, hidden: !b.hidden } : x)))} />
                    <Tools i={i} count={doc.blocks.length} name={def.label} move={(by) => setBlocks(moved(doc.blocks, i, by))} copy={def.only ? null : () => { const c = { ...withKeys(def.fields, b), anchor: '', _k: newKey() }; const out = [...doc.blocks]; out.splice(i + 1, 0, c); setBlocks(out); setOpen(c._k); }} remove={def.only ? null : async () => await ask({ title: `Remove “${def.label}” from this page?`, action: 'Remove', danger: 'delete' }) && setBlocks(doc.blocks.filter((x) => x !== b))} />
                  </div>
                  {on && <div className="px-5 pb-5 border-t pt-4"><Fields fields={{ ...def.fields, anchor: schema.common.anchor }} value={b} onChange={(v) => setBlocks(doc.blocks.map((x) => (x === b ? v : x)))} ctx={{ linkList: 'website-links' }} /></div>}
                </section>
                {addBox(i + 1)}
              </div>
            );
          })}
        </div>

        {(page.changed || (page.published && !page.locked)) && (
          <section className="flex flex-wrap items-center gap-3 text-sm text-gray-600">
            {page.liveAt && <span>Last published {day(page.liveAt)}.</span>}
            {page.changed && <button type="button" disabled={busy} onClick={step('discard', { title: 'Drop unpublished changes?', text: 'The page goes back to what the website shows now.', action: 'Drop changes' })} className={plain}>Drop unpublished changes</button>}
            {page.published && !page.locked && <button type="button" disabled={busy} onClick={step('unpublish', { title: 'Take this page off the website?', text: 'The draft stays here.', action: 'Take off' })} className={`${plain} text-red-700`}>Take off the website</button>}
          </section>
        )}
      </div>
    </div>
  );
}
