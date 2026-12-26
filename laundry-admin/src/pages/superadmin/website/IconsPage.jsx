import { useCallback, useEffect, useState } from 'react';
import { ask, askText } from '../../../components/AskDialog';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import IconSizeHelp from '../../../components/IconSizeHelp';
import { ICON_TYPES, readIcon } from '../../../utils/iconFile';
import { dark, fail, input, pictureUrl, plain } from './shared';

/** Super Admin → Website → Icons: pictures every store can choose for its items and categories */
export default function IconsPage() {
  const [icons, setIcons] = useState(null); const [down, setDown] = useState('');
  const [picture, setPicture] = useState(''); const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => superApi.get('/website/icons').then((r) => { setIcons(r.data); setDown(''); }).catch((e) => setDown(e.message || 'No answer')), []);
  useEffect(() => { load(); }, [load]);

  const choose = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    try {
      setPicture(await readIcon(file));
      setName((n) => n || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 40));
    } catch (err) { fail(err); }
  };
  const run = async (work, said) => { setBusy(true); try { await work(); toast.success(said); await load(); return true; } catch (err) { fail(err); return false; } finally { setBusy(false); } };
  const add = async (e) => {
    e.preventDefault(); if (busy || !picture || !name.trim()) return;
    if (await run(() => superApi.post('/website/icons', { image: picture, name }), 'Icon added')) { setPicture(''); setName(''); }
  };
  const rename = async (icon) => { const to = await askText({ title: 'Rename this icon', label: 'Name', initial: icon.name, action: 'Save', required: true }); if (to && to !== icon.name) run(() => superApi.put(`/website/icons/${icon.id}`, { name: to }), 'Saved'); };
  const remove = async (icon) => { if (await ask({ title: `Delete “${icon.name}”?`, text: 'Stores can no longer choose it. Items that already use it keep it.', action: 'Delete', danger: 'delete' })) run(() => superApi.delete(`/website/icons/${icon.id}`), 'Icon deleted'); };

  return (
    <div className="max-w-5xl space-y-5">
      <div><h2 className="text-2xl font-bold text-gray-800">Icons</h2><p className="text-sm text-gray-500">Icons you add here can be chosen in every store, for its items and categories. Owners can also upload their own.</p></div>
      <form onSubmit={add} className="bg-white rounded-xl shadow-sm p-5 space-y-4">
        <h3 className="font-semibold text-gray-800">Add an icon</h3>
        <div className="flex flex-wrap items-center gap-4">
          <span className="w-24 h-24 rounded-xl border border-dashed bg-gray-50 grid place-items-center text-xs text-gray-400 overflow-hidden">{picture ? <img src={picture} alt="The chosen icon" className="w-full h-full object-contain" /> : '512 × 512'}</span>
          <label className={`${plain} cursor-pointer focus-within:ring-2 focus-within:ring-slate-800`}>{picture ? 'Choose another picture' : 'Choose a picture'}<input type="file" accept={ICON_TYPES} className="sr-only" onChange={choose} /></label>
          <IconSizeHelp />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[14rem] max-w-sm text-xs text-gray-500">Name, so owners can find it<input className={input} value={name} maxLength={40} placeholder="e.g. School uniform" onChange={(e) => setName(e.target.value)} /></label>
          <button type="submit" className={dark} disabled={busy || !picture || !name.trim()}>Add icon</button>
        </div>
      </form>
      {down && <p className="text-sm text-red-700" role="alert">{down} <button type="button" className="underline" onClick={load}>Try again</button></p>}
      {!icons ? !down && <p className="text-gray-400">Loading…</p> : (
        <section className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="font-semibold text-gray-800 mb-3">Icons in every store ({icons.length})</h3>
          {!icons.length ? <p className="text-sm text-gray-500">None yet. Stores still have the built-in library and their own uploads.</p> : (
            <ul className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">{icons.map((icon) => (
              <li key={icon.id} className="border rounded-lg p-3 text-center">
                <img src={pictureUrl(icon.image)} alt="" loading="lazy" className="w-16 h-16 mx-auto object-contain" />
                <p dir="auto" className="mt-2 text-sm text-gray-800 truncate" title={icon.name}>{icon.name}</p>
                <p className="mt-1 text-xs"><button type="button" disabled={busy} className="text-slate-600 underline" onClick={() => rename(icon)}>Rename</button><button type="button" disabled={busy} className="ml-3 text-red-700 underline" onClick={() => remove(icon)}>Delete</button></p>
              </li>
            ))}</ul>
          )}
          <p className="mt-4 text-xs text-gray-500">A new icon shows in the stores within about a minute.</p>
        </section>
      )}
    </div>
  );
}
