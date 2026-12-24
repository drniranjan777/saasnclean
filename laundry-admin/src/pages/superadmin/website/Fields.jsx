import { useEffect, useState } from 'react';
import { HiOutlineChevronDown, HiOutlineChevronUp, HiOutlineDuplicate, HiOutlinePhotograph, HiOutlinePlus, HiOutlineTrash, HiOutlineX } from 'react-icons/hi';
import superApi from '../../../api/superadmin';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import { dark, fail, input, pictureUrl, plain } from './shared';

/** The forms are made from the server's description of the blocks (laundry-backend/src/config/website-blocks.js) */
let last = 0;
export const newKey = () => { last += 1; return `k${last}`; };
export const emptyOf = (f) => {
  if (f.type === 'group') return Object.fromEntries(Object.entries(f.fields).map(([k, x]) => [k, emptyOf(x)]));
  if (f.type === 'list') return [];
  if (f.type === 'bool') return false;
  if (f.type === 'number') return f.min;
  return f.type === 'select' ? Object.keys(f.options)[0] : '';
};
/** Gives the items of every list a key of their own, so a moved one keeps its open form. The server leaves the keys out. */
export const withKeys = (fields, value) => Object.fromEntries(Object.entries(value || {}).map(([k, v]) => {
  const f = fields[k];
  if (f?.type === 'group') return [k, withKeys(f.fields, v)];
  if (f?.type === 'list' && f.fields) return [k, (v || []).map((x) => ({ ...withKeys(f.fields, x), _k: newKey() }))];
  return [k, v];
}));
export const moved = (list, i, by) => { const out = [...list]; const [x] = out.splice(i, 1); out.splice(i + by, 0, x); return out; };

export const IconButton = ({ label, icon: Icon, danger, ...rest }) => <button type="button" title={label} aria-label={label} className={`p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 ${danger ? 'hover:text-red-700' : 'hover:text-gray-900'}`} {...rest}><Icon className="w-[18px] h-[18px]" /></button>;
/** Move, copy and remove buttons of one item in a list */
export const Tools = ({ i, count, name, move, copy, remove }) => (
  <span className="flex flex-shrink-0">
    <IconButton label={`Move ${name} up`} icon={HiOutlineChevronUp} disabled={i === 0} onClick={() => move(-1)} />
    <IconButton label={`Move ${name} down`} icon={HiOutlineChevronDown} disabled={i === count - 1} onClick={() => move(1)} />
    {copy && <IconButton label={`Copy ${name}`} icon={HiOutlineDuplicate} onClick={copy} />}
    {remove && <IconButton label={`Remove ${name}`} icon={HiOutlineTrash} danger onClick={remove} />}
  </span>
);

const readImage = (file) => new Promise((ok, no) => {
  const url = URL.createObjectURL(file); const img = new Image();
  img.onload = () => {
    // Pictures straight from a phone are far bigger than a page needs
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight)); const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/webp', .86));
  };
  img.onerror = () => { URL.revokeObjectURL(url); no(new Error('This file is not a picture the browser can open. Use JPG, PNG or WebP.')); };
  img.src = url;
});
function PictureDialog({ onPick, onClose }) {
  const [list, setList] = useState(null); const [busy, setBusy] = useState(false); const [address, setAddress] = useState('');
  const { ref, onKeyDown } = useDialogFocus();
  useEffect(() => { superApi.get('/website/images').then((r) => setList(r.data)).catch((e) => { fail(e); setList([]); }); }, []);
  const add = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    setBusy(true);
    try { const r = await superApi.post('/website/images', { dataUrl: await readImage(file), name: file.name }); onPick(r.data.image); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } else onKeyDown(e); }} role="dialog" aria-modal="true" aria-label="Choose a picture" tabIndex={-1} className="w-full max-w-3xl max-h-[85vh] overflow-y-auto bg-white rounded-xl p-5">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-gray-800">Choose a picture</h3><IconButton label="Close" icon={HiOutlineX} onClick={onClose} /></div>
        <p className="mt-1 text-sm text-gray-500">Give the file a clear name before you add it, such as laundry-pickup-dubai.jpg. Google reads it.</p>
        <label className={`${dark} mt-4 cursor-pointer focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-slate-800`}>{busy ? 'Adding…' : 'Add from this computer'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={add} /></label>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {list?.map((src) => <button key={src} type="button" onClick={() => onPick(src)} className="rounded-lg border overflow-hidden text-left hover:border-slate-800"><img src={pictureUrl(src)} alt="" loading="lazy" className="w-full h-28 object-cover bg-gray-100" /><span className="block px-2 py-1 text-xs text-gray-600 truncate">{src.split('/').pop()}</span></button>)}
        </div>
        {list && !list.length && <p className="text-sm text-gray-500">No pictures yet.</p>}
        <div className="mt-5 pt-4 border-t flex flex-wrap items-end gap-3"><label className="flex-1 min-w-[14rem] text-xs text-gray-500">Or the address of a picture on another site<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://" className={input} /></label><button type="button" className={plain} disabled={!address.startsWith('https://')} onClick={() => onPick(address.trim())}>Use it</button></div>
      </div>
    </div>
  );
}
const Picture = ({ f, value, onChange }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs text-gray-500"><span>{f.label}</span>
      <div className="mt-1 flex items-center gap-3">
        {value ? <img src={pictureUrl(value)} alt="" className="h-20 w-32 object-cover rounded-lg border bg-gray-50" /> : <span className="h-20 w-32 rounded-lg border border-dashed grid place-items-center text-gray-400"><HiOutlinePhotograph className="w-6 h-6" /></span>}
        <button type="button" className={plain} onClick={() => setOpen(true)} aria-label={`${value ? 'Change' : 'Choose'}: ${f.label}`}>{value ? 'Change' : 'Choose'}</button>{value && <button type="button" className={plain} onClick={() => onChange('')} aria-label={`Remove: ${f.label}`}>Remove</button>}
      </div>
      {open && <PictureDialog onClose={() => setOpen(false)} onPick={(src) => { onChange(src); setOpen(false); }} />}
    </div>
  );
};

const Items = ({ f, value, onChange, ctx }) => {
  const [open, setOpen] = useState(null);
  const put = (i, x) => onChange(value.map((v, k) => (k === i ? x : v)));
  const add = () => { const item = { ...emptyOf({ type: 'group', fields: f.fields }), _k: newKey() }; onChange([...value, item]); setOpen(item._k); };
  return (
    <fieldset className="min-w-0"><legend className="text-xs text-gray-500">{f.label}</legend>
      <ul className="mt-1 border rounded-lg divide-y">
        {value.map((x, i) => {
          const name = x[f.itemLabel] || `${f.label} ${i + 1}`;
          return (
            <li key={x._k || i}>
              <div className="flex items-center gap-2 pl-3 pr-1">
                <button type="button" aria-expanded={open === x._k} onClick={() => setOpen(open === x._k ? null : x._k)} className="flex-1 min-w-0 py-2.5 text-left text-sm font-medium text-gray-800 truncate" dir="auto">{name}</button>
                <Tools i={i} count={value.length} name={name} move={(by) => onChange(moved(value, i, by))} remove={() => onChange(value.filter((_, k) => k !== i))} />
              </div>
              {open === x._k && <div className="px-3 pb-4"><Fields fields={f.fields} value={x} onChange={(v) => put(i, v)} ctx={ctx} /></div>}
            </li>
          );
        })}
        <li><button type="button" disabled={value.length >= f.maxItems} onClick={add} className="flex items-center gap-1.5 w-full px-3 py-2.5 text-sm text-slate-700 font-medium disabled:opacity-40"><HiOutlinePlus className="w-4 h-4" />Add</button></li>
      </ul>
    </fieldset>
  );
};

const Field = ({ f, value, onChange, ctx }) => {
  if (f.type === 'group') return <fieldset className="min-w-0 border rounded-lg p-4"><legend className="px-1 text-sm font-semibold text-gray-700">{f.label}</legend><Fields fields={f.fields} value={value || {}} onChange={onChange} ctx={ctx} /></fieldset>;
  if (f.type === 'list' && f.fields) return <Items f={f} value={value || []} onChange={onChange} ctx={ctx} />;
  if (f.type === 'list') return <label className="block text-xs text-gray-500">{f.label}, one on each line<textarea dir="auto" rows={Math.min(10, Math.max(3, (value || []).length + 1))} value={(value || []).join('\n')} onChange={(e) => onChange(e.target.value ? e.target.value.split('\n') : [])} className={input} /></label>;
  if (f.type === 'image') return <Picture f={f} value={value} onChange={onChange} />;
  if (f.type === 'bool') return <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{f.label}</label>;
  if (f.type === 'select') return <label className="block text-xs text-gray-500">{f.label}<select value={value} onChange={(e) => onChange(e.target.value)} className={input}>{Object.entries(f.options).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>;
  if (f.type === 'number') return <label className="block text-xs text-gray-500">{f.label}<input type="number" min={f.min} max={f.max} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} className={input} /></label>;
  const text = value || ''; const [low, high] = f.good || [];
  const props = { value: text, maxLength: f.max, onChange: (e) => onChange(e.target.value), className: input };
  return (
    <label className="block text-xs text-gray-500"><span className="flex justify-between gap-3"><span>{f.label}</span>{f.good && <span className={text.length >= low && text.length <= high ? 'text-green-700' : 'text-amber-700'}>{text.length} letters. Best: {low} to {high}</span>}</span>
      {f.type === 'link' ? <input {...props} dir="ltr" list={ctx?.linkList} placeholder="/page, #block or https://" /> : f.type === 'text' ? <input {...props} dir="auto" /> : <textarea {...props} dir="auto" rows={f.type === 'rich' ? 9 : 3} />}
      {f.type === 'rich' && <span className="block mt-1">Leave an empty line between paragraphs. **bold** makes bold, [text](/page) makes a link, a line that starts with &quot;- &quot; is a list item, ### makes a small heading.</span>}
    </label>
  );
};
const wide = (f) => ['group', 'list', 'textarea', 'rich', 'image'].includes(f.type);
export const Fields = ({ fields, value, onChange, ctx }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
    {Object.entries(fields).map(([k, f]) => <div key={k} className={wide(f) || (f.type === 'text' && f.max > 160) ? 'md:col-span-2 min-w-0' : 'min-w-0'}><Field f={f} value={value[k]} onChange={(v) => onChange({ ...value, [k]: v })} ctx={ctx} /></div>)}
  </div>
);
