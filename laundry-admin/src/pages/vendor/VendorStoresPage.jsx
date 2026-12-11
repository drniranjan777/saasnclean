import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { vendorApi } from '../../api/vendor';
import { errMsg } from '../../utils/billing';
import {
  HiOutlineOfficeBuilding, HiOutlineShoppingBag, HiOutlineTruck, HiOutlineLocationMarker, HiOutlinePlus, HiOutlinePencil, HiOutlineX,
} from 'react-icons/hi';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];

const blankHours = () => Object.fromEntries(DAYS.map(([d]) => [d, { open: '', close: '' }]));
const normaliseHours = (raw) => {
  const base = blankHours();
  if (raw && typeof raw === 'object') {
    for (const [d] of DAYS) {
      const v = raw[d] || raw[d?.toUpperCase?.()];
      if (v && typeof v === 'object') base[d] = { open: v.open || '', close: v.close || '' };
    }
  }
  return base;
};

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs text-gray-500 mb-1">{label}</span>
      {children}
    </label>
  );
}
const inputCls = 'w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40';

function StoreEditorModal({ store, onClose, onSaved }) {
  const editing = !!store;
  const [form, setForm] = useState(() => ({
    name: store?.name || '', code: store?.code || '', invoicePrefix: store?.invoicePrefix || '',
    addressLine: store?.addressLine || '', city: store?.city || '', state: store?.state || '', pincode: store?.pincode || '',
    phone: store?.phone || '', email: store?.email || '', gstin: store?.gstin || '',
    description: store?.description || '', logoUrl: store?.logoUrl || '', bannerUrl: store?.bannerUrl || '',
    latitude: store?.latitude ?? '', longitude: store?.longitude ?? '', serviceRadiusKm: store?.serviceRadiusKm ?? '',
    isActive: store?.isActive !== false,
  }));
  const [hours, setHours] = useState(() => normaliseHours(store?.hours));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setHour = (day, field) => (e) => setHours((h) => ({ ...h, [day]: { ...h[day], [field]: e.target.value } }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Store name is required'); return; }
    if (!editing && !/^[A-Z0-9]{2,10}$/.test(form.code.trim().toUpperCase())) { toast.error('Code must be 2–10 letters or digits'); return; }
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        addressLine: form.addressLine, city: form.city, state: form.state, pincode: form.pincode,
        phone: form.phone, email: form.email, gstin: form.gstin,
        description: form.description, logoUrl: form.logoUrl, bannerUrl: form.bannerUrl,
        latitude: form.latitude, longitude: form.longitude, serviceRadiusKm: form.serviceRadiusKm,
        isActive: form.isActive,
        hours,
      };
      if (editing) {
        if (form.code.trim()) body.code = form.code.trim().toUpperCase();
        if (form.invoicePrefix.trim()) body.invoicePrefix = form.invoicePrefix.trim().toUpperCase();
        await vendorApi.updateStore(store.id, body);
        toast.success('Store updated');
      } else {
        body.code = form.code.trim().toUpperCase();
        if (form.invoicePrefix.trim()) body.invoicePrefix = form.invoicePrefix.trim().toUpperCase();
        await vendorApi.createStore(body);
        toast.success('Store created');
      }
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, 'Could not save the store'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="font-semibold text-gray-800">{editing ? `Edit ${store.name}` : 'New store'}</h3>
          <button onClick={onClose}><HiOutlineX className="w-5 h-5 text-gray-400" /></button>
        </div>
        <form onSubmit={save} className="p-5 space-y-5 overflow-y-auto">
          <section>
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Basics</h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Store name" className="col-span-2"><input value={form.name} onChange={set('name')} className={inputCls} /></Field>
              <Field label="Code (2–10)"><input value={form.code} onChange={set('code')} placeholder="KRM" className={`${inputCls} uppercase`} /></Field>
              <Field label="Invoice prefix"><input value={form.invoicePrefix} onChange={set('invoicePrefix')} placeholder="Defaults to code" className={`${inputCls} uppercase`} /></Field>
            </div>
            <label className="flex items-center gap-2 mt-3 text-sm text-gray-700">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} className="w-4 h-4" />
              Active (visible in the marketplace)
            </label>
          </section>

          <section>
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Address & contact</h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Address" className="col-span-2"><input value={form.addressLine} onChange={set('addressLine')} className={inputCls} /></Field>
              <Field label="City"><input value={form.city} onChange={set('city')} className={inputCls} /></Field>
              <Field label="State"><input value={form.state} onChange={set('state')} className={inputCls} /></Field>
              <Field label="Pincode"><input value={form.pincode} onChange={set('pincode')} className={inputCls} /></Field>
              <Field label="Phone"><input value={form.phone} onChange={set('phone')} className={inputCls} /></Field>
              <Field label="Email"><input value={form.email} onChange={set('email')} className={inputCls} /></Field>
              <Field label="GSTIN"><input value={form.gstin} onChange={set('gstin')} className={`${inputCls} uppercase`} /></Field>
            </div>
          </section>

          <section>
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Storefront & discovery</h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Description" className="col-span-2"><textarea value={form.description} onChange={set('description')} rows={2} className={inputCls} /></Field>
              <Field label="Logo URL"><input value={form.logoUrl} onChange={set('logoUrl')} className={inputCls} /></Field>
              <Field label="Banner URL"><input value={form.bannerUrl} onChange={set('bannerUrl')} className={inputCls} /></Field>
              <Field label="Latitude"><input type="number" step="any" value={form.latitude} onChange={set('latitude')} className={inputCls} /></Field>
              <Field label="Longitude"><input type="number" step="any" value={form.longitude} onChange={set('longitude')} className={inputCls} /></Field>
              <Field label="Service radius (km)"><input type="number" step="any" value={form.serviceRadiusKm} onChange={set('serviceRadiusKm')} className={inputCls} /></Field>
            </div>
          </section>

          <section>
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Opening hours</h4>
            <div className="space-y-1.5">
              {DAYS.map(([d, label]) => (
                <div key={d} className="flex items-center gap-2">
                  <span className="w-10 text-sm text-gray-600">{label}</span>
                  <input type="time" value={hours[d].open} onChange={setHour(d, 'open')} className="px-2 py-1.5 border rounded-lg text-sm" />
                  <span className="text-gray-400">–</span>
                  <input type="time" value={hours[d].close} onChange={setHour(d, 'close')} className="px-2 py-1.5 border rounded-lg text-sm" />
                  <span className="text-xs text-gray-400">{(!hours[d].open || !hours[d].close) ? 'Closed' : ''}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="flex justify-end gap-2 border-t -mx-5 px-5 pt-4">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary-dark disabled:opacity-50">
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create store'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, value, label }) {
  return (
    <div>
      <Icon className="w-4 h-4 text-gray-400 mx-auto" />
      <p className="text-lg font-bold text-gray-800 mt-1">{value}</p>
      <p className="text-[11px] text-gray-400">{label}</p>
    </div>
  );
}

export default function VendorStoresPage() {
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | 'new' | store

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await vendorApi.stores();
      setStores(Array.isArray(r.data) ? r.data : []);
    } catch {
      setStores([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-800">Stores</h2>
        <button onClick={() => setModal('new')} className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark">
          <HiOutlinePlus className="w-4 h-4" /> Add store
        </button>
      </div>

      {loading ? (
        <div className="py-20 text-center text-gray-400">Loading…</div>
      ) : stores.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm py-16 text-center text-gray-500">No stores yet. Add your first branch.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {stores.map((s) => (
            <div key={s.id} className="bg-white rounded-xl shadow-sm p-5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <HiOutlineOfficeBuilding className="w-5 h-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-800 truncate">{s.name}</p>
                    <p className="text-xs text-gray-400">{s.code}</p>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {s.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              {(s.addressLine || s.city) && (
                <p className="text-sm text-gray-500 mt-3 flex items-start gap-1.5">
                  <HiOutlineLocationMarker className="w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5" />
                  <span>{[s.addressLine, s.city, s.pincode].filter(Boolean).join(', ')}</span>
                </p>
              )}

              <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t text-center">
                <Stat icon={HiOutlineShoppingBag} value={s.counts?.orders ?? 0} label="Orders" />
                <Stat icon={HiOutlineTruck} value={s.counts?.drivers ?? 0} label="Drivers" />
                <Stat icon={HiOutlineLocationMarker} value={s.counts?.pincodes ?? 0} label="Pincodes" />
              </div>
              {Array.isArray(s.managers) && s.managers.length > 0 && (
                <p className="text-xs text-gray-400 mt-3">Managers: {s.managers.map((m) => m.name).join(', ')}</p>
              )}
              <button onClick={() => setModal(s)} className="mt-4 inline-flex items-center gap-1 text-primary text-sm font-medium hover:underline">
                <HiOutlinePencil className="w-4 h-4" /> Edit store
              </button>
            </div>
          ))}
        </div>
      )}

      {modal && (
        <StoreEditorModal
          store={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
    </div>
  );
}
