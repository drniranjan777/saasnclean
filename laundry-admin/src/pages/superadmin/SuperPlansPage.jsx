import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { HiPencil, HiPlus, HiTrash, HiX } from 'react-icons/hi';
import superApi from '../../api/superadmin';
import { errMsg } from '../../utils/billing';

const EMPTY = { name: '', price: '', durationType: 'month', duration: '30', discountPercent: '', trialDays: '', freeDelivery: false, description: '', features: '', sortOrder: '' };
const per = (p) => (p.durationType === 'year' ? 'year' : p.durationType === 'days' ? `${p.duration} days` : 'month');

/** Super Admin → customer subscription plans (all stores). Switched-off plans stay listed here. */
export default function SuperPlansPage() {
  const [plans, setPlans] = useState(null);
  const [form, setForm] = useState(null); // null = closed; { ...EMPTY, id? } = open
  const [saving, setSaving] = useState(false);

  const load = () => superApi.get('/plans').then(r => setPlans(r.data)).catch(err => { toast.error(errMsg(err)); setPlans(p => p || []); });
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const edit = (p) => setForm({
    id: p.id, name: p.name, price: String(p.price), durationType: p.durationType || 'month', duration: String(p.duration ?? 30),
    discountPercent: p.discountPercent ? String(p.discountPercent) : '', trialDays: p.trialDays ? String(p.trialDays) : '',
    freeDelivery: !!p.freeDelivery, description: p.description || '', features: (p.features || []).join('\n'), sortOrder: p.sortOrder ? String(p.sortOrder) : '',
  });

  const save = async () => {
    if (!form.name.trim() || form.price === '') { toast.error('Enter a name and a price'); return; }
    const was = form.id && plans?.find(p => p.id === form.id);
    const lessDiscount = was && Number(form.discountPercent || 0) < Number(was.discountPercent || 0);
    const noFreeDelivery = was && was.freeDelivery && !form.freeDelivery;
    if (was && was.subscribers.running > 0 && (lessDiscount || noFreeDelivery)
      && !confirm(`${was.subscribers.running} customer${was.subscribers.running === 1 ? ' has' : 's have'} ${was.name} now. ${[lessDiscount && 'The smaller discount', noFreeDelivery && 'Paid delivery'].filter(Boolean).join(' and ')} will apply to their next orders too. Save?`)) return;
    setSaving(true);
    try {
      const body = {
        name: form.name, price: Number(form.price), durationType: form.durationType, duration: form.durationType === 'days' ? Number(form.duration) : undefined,
        discountPercent: form.discountPercent === '' ? 0 : Number(form.discountPercent), trialDays: form.trialDays === '' ? 0 : Number(form.trialDays),
        freeDelivery: form.freeDelivery, description: form.description, features: form.features.split('\n'), sortOrder: form.sortOrder === '' ? 0 : Number(form.sortOrder),
      };
      const res = form.id ? await superApi.put(`/plans/${form.id}`, body) : await superApi.post('/plans', body);
      toast.success(res.message);
      setForm(null);
      load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (p) => {
    if (p.isActive && !confirm(`Switch off ${p.name}? Customers can't buy it any more; the ${p.subscribers.running} with it now keep their benefits until their end date.`)) return;
    try {
      const res = await superApi.put(`/plans/${p.id}`, { isActive: !p.isActive });
      toast.success(`${p.name} switched ${p.isActive ? 'off' : 'on'}`);
      setPlans(list => list.map(x => (x.id === p.id ? res.data : x)));
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const remove = async (p) => {
    if (!confirm(`Delete ${p.name}? This can't be undone.`)) return;
    try {
      const res = await superApi.delete(`/plans/${p.id}`);
      toast.success(res.message);
      load();
    } catch (err) {
      toast.error(errMsg(err), { duration: 8000 });
    }
  };

  const input = 'px-3 py-2 border rounded-lg text-sm w-full';
  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Subscription Plans</h2>
          <p className="text-sm text-gray-500">The plans customers of every store can buy in the app.</p>
        </div>
        <button onClick={() => setForm(form ? null : { ...EMPTY })} className="flex items-center gap-2 px-4 py-2 bg-slate-800 text-white rounded-lg text-sm font-medium hover:bg-slate-900 self-start">
          {form ? <HiX className="w-4 h-4" /> : <HiPlus className="w-4 h-4" />}{form ? 'Close' : 'Add plan'}
        </button>
      </div>

      {form && (
        <div className="bg-white rounded-xl shadow-sm p-5 mb-6">
          <h3 className="font-semibold mb-4">{form.id ? `Edit ${form.name || 'plan'}` : 'New plan'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="text-sm text-gray-600">Name<input value={form.name} onChange={set('name')} maxLength={60} placeholder="e.g. Gold" className={`${input} mt-1`} /></label>
            <label className="text-sm text-gray-600">Price (₹)<input type="number" min="0" step="0.01" value={form.price} onChange={set('price')} className={`${input} mt-1`} /></label>
            <label className="text-sm text-gray-600">Billed
              <select value={form.durationType} onChange={set('durationType')} className={`${input} mt-1`}>
                <option value="month">Monthly</option><option value="year">Yearly</option><option value="days">Every N days</option>
              </select>
            </label>
            {form.durationType === 'days'
              ? <label className="text-sm text-gray-600">Days<input type="number" min="1" max="3650" value={form.duration} onChange={set('duration')} className={`${input} mt-1`} /></label>
              : <div className="hidden lg:block" />}
            <label className="text-sm text-gray-600">Discount on services (%)<input type="number" min="0" max="100" value={form.discountPercent} onChange={set('discountPercent')} placeholder="0" className={`${input} mt-1`} /></label>
            <label className="text-sm text-gray-600">Free trial (days)<input type="number" min="0" max="365" value={form.trialDays} onChange={set('trialDays')} placeholder="0 = none" className={`${input} mt-1`} /></label>
            <label className="text-sm text-gray-600">Order in the app<input type="number" min="0" max="1000" value={form.sortOrder} onChange={set('sortOrder')} placeholder="0" className={`${input} mt-1`} /></label>
            <label className="flex items-center gap-2 text-sm text-gray-700 pt-6"><input type="checkbox" checked={form.freeDelivery} onChange={set('freeDelivery')} className="rounded" />Free delivery</label>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
            <label className="text-sm text-gray-600">Description<textarea value={form.description} onChange={set('description')} rows={3} maxLength={1000} className={`${input} mt-1`} /></label>
            <label className="text-sm text-gray-600">Features (one per line)<textarea value={form.features} onChange={set('features')} rows={3} className={`${input} mt-1`} /></label>
          </div>
          {form.id && <p className="text-xs text-gray-500 mt-3">A new price or length applies to new purchases only. A new discount or free-delivery setting applies straight away, including to customers who have this plan now.</p>}
          <button onClick={save} disabled={saving} className="mt-4 px-4 py-2 bg-slate-800 text-white rounded-lg text-sm hover:bg-slate-900 disabled:opacity-50">{saving ? 'Saving...' : form.id ? 'Save plan' : 'Create plan'}</button>
        </div>
      )}

      {plans === null ? <p className="text-gray-400 text-center py-8">Loading...</p>
        : plans.length === 0 ? <p className="text-gray-400 text-center py-8">No plans yet.</p>
          : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {plans.map(p => (
                <div key={p.id} className={`bg-white rounded-xl shadow-sm p-5 relative ${p.isActive ? '' : 'opacity-70'}`}>
                  <div className="absolute top-3 right-3 flex gap-1">
                    <button onClick={() => edit(p)} className="p-1 text-gray-400 hover:text-blue-500" title="Edit" aria-label={`Edit ${p.name}`}><HiPencil className="w-4 h-4" /></button>
                    <button onClick={() => remove(p)} className="p-1 text-gray-400 hover:text-red-500" title="Delete" aria-label={`Delete ${p.name}`}><HiTrash className="w-4 h-4" /></button>
                  </div>
                  <h3 className="text-lg font-bold text-gray-800 pr-14">{p.name}</h3>
                  <p className="text-2xl font-bold text-slate-800 mt-1">₹{Number(p.price).toLocaleString('en-IN')}<span className="text-sm text-gray-400 font-normal">/{per(p)}</span></p>
                  {p.description && <p className="text-sm text-gray-500 mt-2">{p.description}</p>}
                  <div className="mt-3 flex gap-2 text-xs flex-wrap">
                    {p.freeDelivery && <span className="px-2 py-1 bg-green-50 text-green-700 rounded-full">Free delivery</span>}
                    {Number(p.discountPercent) > 0 && <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-full">{Number(p.discountPercent)}% off</span>}
                    {p.trialDays > 0 && <span className="px-2 py-1 bg-yellow-50 text-yellow-700 rounded-full">{p.trialDays}-day trial</span>}
                  </div>
                  <div className="mt-4 pt-3 border-t flex items-center justify-between gap-2 text-sm">
                    <span className="text-gray-600"><b>{p.subscribers.running}</b> running · {p.subscribers.total} total</span>
                    <button onClick={() => toggle(p)} className={`px-2.5 py-1 rounded-full text-xs font-medium ${p.isActive ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'}`}>
                      {p.isActive ? 'On sale' : 'Switched off'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
    </div>
  );
}
