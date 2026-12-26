import { tServer, country, named } from '../i18n';
import { ask } from '../components/AskDialog';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlinePlus, HiOutlinePencil, HiOutlineTrash, HiOutlineCurrencyRupee, HiOutlineStar } from 'react-icons/hi';
import { mediaUrl } from '../api/company';
import api from '../api/axios';
import { errMsg, rupee } from '../utils/billing';

const EMPTY = { name: '', nameAr: '', code: '', description: '', sortOrder: 0, isActive: true };

/**
 * Service master: Wash & Iron, Wash & Fold, Dry Cleaning, Steam Ironing… The pickup partner picks a service per garment; the
 * store prices garments from the service price (if set), else the store's price, else the catalogue price.
 */
export default function ServicesPage() {
  const [services, setServices] = useState([]);
  const [form, setForm] = useState(null); // null | { ...service } (id present = edit)
  const [pricing, setPricing] = useState(null); // { service, items }
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('');
  const navigate = useNavigate();

  const load = () => api.get('/admin/services').then(r => setServices(r.data || [])).catch(err => toast.error(errMsg(err)));
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    try {
      const body = { name: form.name, ...(country.arabic && { nameAr: form.nameAr || '' }), code: form.code, description: form.description, sortOrder: Number(form.sortOrder) || 0, isActive: form.isActive };
      const res = form.id ? await api.put(`/admin/services/${form.id}`, body) : await api.post('/admin/services', body);
      toast.success(res.message);
      setForm(null);
      load();
    } catch (err) { toast.error(errMsg(err)); } finally { setSaving(false); }
  };
  const makeDefault = async (s) => {
    try { const res = await api.put(`/admin/services/${s.id}`, { isDefault: true }); toast.success(`${named(s.name)} is now the default service`); load(); return res; } catch (err) { toast.error(errMsg(err)); return null; }
  };
  const remove = async (s) => {
    if (!await ask({ title: `Delete ${named(s.name)}?`, text: 'If orders use this service, it is switched off instead, and those orders keep it.', action: 'Delete', danger: 'delete' })) return;
    try { const res = await api.delete(`/admin/services/${s.id}`); toast.success(res.message); load(); } catch (err) { toast.error(errMsg(err)); }
  };
  const openPrices = async (s) => {
    try { const res = await api.get(`/admin/services/${s.id}/prices`); setPricing({ ...res.data, items: res.data.items.map(i => ({ ...i, edit: i.price === null ? '' : String(i.price), wasAvailable: i.isAvailable })) }); } catch (err) { toast.error(errMsg(err)); }
  };
  /** To the Items page, where items are added and renamed */
  const toItems = async (query) => {
    const changed = pricing.items.some(i => i.edit !== (i.price === null ? '' : String(i.price)) || i.isAvailable !== i.wasAvailable);
    if (changed && !await ask({ title: 'Leave without saving?', text: 'The prices you changed here are not saved yet.', action: 'Leave', danger: true })) return;
    navigate(`/catalogue?${query}`);
  };
  const savePrices = async () => {
    setSaving(true);
    try {
      const prices = pricing.items.map(i => ({ itemId: i.itemId, price: i.edit === '' ? null : Number(i.edit), isAvailable: i.isAvailable }));
      const res = await api.put(`/admin/services/${pricing.service.id}/prices`, { prices });
      toast.success(res.message);
      setPricing(null);
      load();
    } catch (err) { toast.error(errMsg(err)); } finally { setSaving(false); }
  };

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Services</h2>
          <p className="text-sm text-gray-500">Shown to pickup partners when they record garments, and used to price each garment at the store.</p>
        </div>
        <button onClick={() => setForm({ ...EMPTY })} className="inline-flex items-center gap-1 px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium"><HiOutlinePlus className="w-4 h-4" />Add service</button>
      </div>

      <div className="bg-white rounded-xl shadow-sm divide-y">
        {services.map(s => (
          <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-[12rem]">
              <p className="font-medium text-gray-800 flex items-center gap-2">{named(s.name)}
                <span className="text-xs font-mono text-gray-400">{s.code}</span>
                {s.isDefault && <span className="text-[11px] px-1.5 py-0.5 rounded bg-primary/15 text-secondary">Default</span>}
                {!s.isActive && <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">Off</span>}
                {s.notSet > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{`Prices not set: ${s.notSet}`}</span>}
              </p>
              <p className="text-xs text-gray-500">{s.description || '—'} · {s.pricedItems} item price{s.pricedItems === 1 ? '' : 's'} set</p>
            </div>
            <button onClick={() => openPrices(s)} className="inline-flex items-center gap-1 px-3 py-1.5 border rounded-lg text-sm"><HiOutlineCurrencyRupee className="w-4 h-4" />Prices</button>
            {!s.isDefault && s.isActive && <button onClick={() => makeDefault(s)} title="Make default" className="p-2 text-gray-400 hover:text-secondary"><HiOutlineStar className="w-4 h-4" /></button>}
            <button onClick={() => setForm({ ...s, description: s.description || '' })} title="Edit" className="p-2 text-gray-400 hover:text-secondary"><HiOutlinePencil className="w-4 h-4" /></button>
            {!s.isDefault && <button onClick={() => remove(s)} title={tServer('Delete')} className="p-2 text-gray-400 hover:text-red-600"><HiOutlineTrash className="w-4 h-4" /></button>}
          </div>
        ))}
        {services.length === 0 && <p className="p-6 text-center text-sm text-gray-400">No services yet.</p>}
      </div>

      {form && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-gray-800">{form.id ? 'Edit service' : 'Add service'}</h3>
            <label className="block text-xs text-gray-500">Name<input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Dry Cleaning" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
            {country.arabic && <label className="block text-xs text-gray-500">Name in Arabic<input dir="rtl" value={form.nameAr || ''} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>}
            <label className="block text-xs text-gray-500">Code<input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="DRY_CLEAN" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-mono" /></label>
            <label className="block text-xs text-gray-500">Description<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
            <div className="flex gap-3">
              <label className="block text-xs text-gray-500 w-24">Order<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
              <label className="flex items-center gap-2 text-sm mt-5"><input type="checkbox" checked={form.isActive} disabled={form.isDefault} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />Active</label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setForm(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
              <button disabled={saving} onClick={save} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Save</button>
            </div>
          </div>
        </div>
      )}

      {pricing && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={() => setPricing(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-800">{named(pricing.service.name)}: prices</h3>
                <button type="button" onClick={() => toItems('new=1')} className="inline-flex items-center gap-1 px-3 py-1.5 border rounded-lg text-sm"><HiOutlinePlus className="w-4 h-4" />Add item</button>
              </div>
              {pricing.items.some(i => !i.servicePricesOnly) && <p className="text-xs text-gray-500">Leave a price blank to use the store or catalogue price. Untick items this service doesn't offer.</p>}
              {pricing.items.some(i => i.servicePricesOnly) && <p className="text-xs text-gray-500">An item can't be billed until its price is set. A new price is for new invoices only. To offer an item with this service, enter its price.</p>}
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter items" className="mt-2 w-full border rounded-lg px-3 py-1.5 text-sm" />
            </div>
            <div className="overflow-y-auto divide-y">
              {pricing.items.filter(i => !filter || `${i.name} ${i.nameAr || ''}`.toLowerCase().includes(filter.trim().toLowerCase())).map(i => (
                <div key={i.itemId} className="flex items-center gap-3 px-5 py-2 text-sm">
                  <input type="checkbox" checked={i.isAvailable} onChange={(e) => setPricing(p => ({ ...p, items: p.items.map(x => x.itemId === i.itemId ? { ...x, isAvailable: e.target.checked } : x) }))} aria-label={`${named(i.name)} offered`} />
                  {i.servicePricesOnly ? (
                    <>
                      {i.imageUrl && <img src={mediaUrl(i.imageUrl)} alt="" className="w-9 h-9 object-contain" />}
                      <span className="flex-1">{named(i.name)}{i.isAvailable && i.edit === '' && <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Price not set</span>}{!i.isAvailable && <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">Not offered</span>}</span>
                    </>
                  ) : <span className="flex-1">{named(i.name)}<span className="text-xs text-gray-400"> · {i.category || ''} · catalogue {rupee(i.basePrice)}</span></span>}
                  <button type="button" onClick={() => toItems(`edit=${i.itemId}`)} title="Edit name and picture" aria-label={`Edit ${named(i.name)}`} className="p-2 text-gray-400 hover:text-secondary"><HiOutlinePencil className="w-4 h-4" /></button>
                  {i.perKg && <span className="text-xs text-gray-500">per kg</span>}
                  <input type="number" min="0" step="0.01" value={i.edit} placeholder={i.servicePricesOnly ? '—' : String(i.basePrice)} aria-label={`Price of ${named(i.name)}`} onChange={(e) => setPricing(p => ({ ...p, items: p.items.map(x => x.itemId === i.itemId ? { ...x, edit: e.target.value, ...(x.servicePricesOnly && e.target.value !== '' && { isAvailable: true }) } : x) }))} className="w-28 border rounded px-2 py-1 text-right" />
                </div>
              ))}
            </div>
            <div className="p-4 border-t flex justify-end gap-2">
              <button onClick={() => setPricing(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
              <button disabled={saving} onClick={savePrices} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Save prices</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
