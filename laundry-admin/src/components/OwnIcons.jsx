import { useEffect, useRef, useState } from 'react';
import { ask } from './AskDialog';
import { HiOutlineTrash, HiOutlineUpload } from 'react-icons/hi';
import api from '../api/axios';
import { mediaUrl } from '../api/company';
import { ICON_TYPES, readIcon } from '../utils/iconFile';
import IconSizeHelp from './IconSizeHelp';

const grid = 'grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-1.5';
const title = 'text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5';

/** In the icon library: upload a picture, and the pictures there already are (the store's own, and those NClean gives every store) */
export default function OwnIcons({ image, search, onPick }) {
  const [list, setList] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    api.get('/admin/icons').then((r) => here.current && setList(r.data)).catch(() => here.current && setList({ own: [], shared: [] }));
    return () => { here.current = false; };
  }, []);

  const upload = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/admin/icons', { image: await readIcon(file), name: file.name });
      if (here.current) onPick(data.image);
    } catch (err) { if (here.current) { setError(err?.message || 'The icon could not be uploaded. Try again.'); setBusy(false); } }
  };
  const remove = async (icon) => {
    if (!await ask({ title: 'Delete this icon?', text: 'It can no longer be chosen. Items that already use it keep it.', action: 'Delete', danger: 'delete' })) return;
    setError('');
    try { await api.delete(`/admin/icons/${icon.id}`); setList((l) => ({ ...l, own: l.own.filter((i) => i.id !== icon.id) })); } catch (err) { setError(err?.message || 'The icon could not be deleted. Try again.'); }
  };

  const q = search.trim().toLowerCase();
  const shared = (list?.shared || []).filter((i) => !q || i.name.toLowerCase().includes(q));
  const tile = (icon, name) => (
    <button key={icon.id} type="button" onClick={() => onPick(icon.image)} title={name} aria-label={name} aria-pressed={image === icon.image} className={`w-full flex flex-col items-center gap-1 rounded-lg border p-2 text-center bg-white hover:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${image === icon.image ? 'border-secondary ring-1 ring-secondary' : ''}`}>
      <img src={mediaUrl(icon.image)} alt="" loading="lazy" className="w-9 h-9 object-contain" />
      {icon.name && <span dir="auto" className="text-[10px] leading-tight text-gray-600 line-clamp-2">{icon.name}</span>}
    </button>
  );
  return (
    <>
      {!q && (
        <div className="bg-white border rounded-lg p-3 flex flex-col sm:flex-row gap-3 sm:items-center">
          <label className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-secondary text-white text-sm font-medium flex-shrink-0 cursor-pointer focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-secondary ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            <HiOutlineUpload className="w-4 h-4" />{busy ? 'Uploading…' : 'Upload your icon'}
            <input type="file" accept={ICON_TYPES} disabled={busy} className="sr-only" onChange={upload} />
          </label>
          <IconSizeHelp />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!q && list?.own.length > 0 && (
        <div>
          <p className={title}>Your icons</p>
          <div className={grid}>{list.own.map((icon) => (
            <div key={icon.id} className="relative">
              {tile(icon, 'Your icon')}
              <button type="button" onClick={() => remove(icon)} title="Delete icon" aria-label="Delete icon" className="absolute top-0.5 end-0.5 p-1 rounded text-gray-400 bg-white/80 hover:text-red-600"><HiOutlineTrash className="w-3.5 h-3.5" /></button>
            </div>
          ))}</div>
        </div>
      )}
      {shared.length > 0 && <div><p className={title}>More icons</p><div className={grid}>{shared.map((icon) => tile(icon, icon.name))}</div></div>}
    </>
  );
}
