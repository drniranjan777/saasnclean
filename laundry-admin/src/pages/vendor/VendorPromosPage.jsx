import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { vendorApi } from '../../api/vendor';
import { rupees, formatDate } from '../../utils/orderStatus';
import { errMsg } from '../../utils/billing';
import { HiOutlinePlus, HiOutlineX, HiOutlinePencil } from 'react-icons/hi';

const EMPTY = { code: '', title: '', discountType: 'percentage', discountValue: '', minOrderAmount: '', maxDiscount: '', validDays: '30', usageLimit: '' };

function PromoModal({ promo, onClose, onSaved }) {
  const editing = !!promo;
  const [form, setForm] = useState(() => (promo ? {
    code: promo.code, title: promo.title || '', discountType: promo.discountType || 'percentage',
    discountValue: promo.discountValue ?? '', minOrderAmount: promo.minOrderAmount ?? '', maxDiscount: promo.maxDiscount ?? '',
    validDays: '30', usageLimit: promo.usageLimit ?? '',
  } : EMPTY));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.code.trim() || !form.title.trim() || form.discountValue === '') { toast.error('Code, title and discount value are required'); return; }
    setSaving(true);
    try {
      const body = {
        title: form.title.trim(),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minOrderAmount: form.minOrderAmount === '' ? 0 : Number(form.minOrderAmount),
        maxDiscount: form.maxDiscount === '' ? null : Number(form.maxDiscount),
        usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
      };
      if (editing) {
        await vendorApi.updatePromo(promo.id, body);
        toast.success('Promotion updated');
      } else {
        await vendorApi.createPromo({ ...body, code: form.code.trim().toUpperCase(), validDays: Number(form.validDays) || 30 });
        toast.success('Promotion created');
      }
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, 'Could not save the promotion'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="font-semibold text-gray-800">{editing ? 'Edit promotion' : 'New promotion'}</h3>
          <button onClick={onClose}><HiOutlineX className="w-5 h-5 text-gray-400" /></button>
        </div>
        <form onSubmit={save} className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Code</label>
              <input value={form.code} onChange={set('code')} disabled={editing} placeholder="SAVE20"
                className="w-full px-3 py-2 border rounded-lg text-sm uppercase disabled:bg-gray-100" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Title</label>
              <input value={form.title} onChange={set('title')} placeholder="Festive offer" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Discount type</label>
              <select value={form.discountType} onChange={set('discountType')} className="w-full px-3 py-2 border rounded-lg text-sm">
                <option value="percentage">Percentage</option>
                <option value="flat">Flat (₹)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Discount value</label>
              <input type="number" min="0" step="0.01" value={form.discountValue} onChange={set('discountValue')} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Min order (₹)</label>
              <input type="number" min="0" value={form.minOrderAmount} onChange={set('minOrderAmount')} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Max discount (₹)</label>
              <input type="number" min="0" value={form.maxDiscount} onChange={set('maxDiscount')} placeholder="No cap" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!editing && (
              <div>
                <label className="block text-xs text-gray-500 mb-1">Valid for (days)</label>
                <input type="number" min="1" value={form.validDays} onChange={set('validDays')} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            )}
            <div>
              <label className="block text-xs text-gray-500 mb-1">Usage limit</label>
              <input type="number" min="0" value={form.usageLimit} onChange={set('usageLimit')} placeholder="Unlimited" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary-dark disabled:opacity-50">
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function VendorPromosPage() {
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | {} | promo

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await vendorApi.promos();
      setPromos(Array.isArray(res.data) ? res.data : []);
    } catch {
      setPromos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async (promo) => {
    try {
      await vendorApi.updatePromo(promo.id, { isActive: !promo.isActive });
      setPromos((list) => list.map((p) => (p.id === promo.id ? { ...p, isActive: !p.isActive } : p)));
    } catch (err) {
      toast.error(errMsg(err, 'Could not update'));
    }
  };

  const headline = (p) => (p.discountType === 'percentage' ? `${Number(p.discountValue)}% off` : `${rupees(p.discountValue)} off`);

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-800">Promotions</h2>
        <button onClick={() => setModal({})} className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark">
          <HiOutlinePlus className="w-4 h-4" /> New promotion
        </button>
      </div>
      <p className="text-sm text-gray-500 mb-4">Coupons you fund. They apply only to orders at your stores.</p>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-gray-400">Loading…</div>
        ) : promos.length === 0 ? (
          <div className="py-16 text-center text-gray-500">No promotions yet. Create your first coupon.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Code</th>
                  <th className="text-left px-4 py-3 font-medium">Discount</th>
                  <th className="text-left px-4 py-3 font-medium">Min order</th>
                  <th className="text-left px-4 py-3 font-medium">Valid until</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {promos.map((p) => (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-secondary">{p.code}</div>
                      <div className="text-xs text-gray-400">{p.title}</div>
                    </td>
                    <td className="px-4 py-3">{headline(p)}</td>
                    <td className="px-4 py-3">{Number(p.minOrderAmount) > 0 ? rupees(p.minOrderAmount) : '—'}</td>
                    <td className="px-4 py-3 text-gray-500">{formatDate(p.validUntil)}</td>
                    <td className="px-4 py-3">
                      <button onClick={() => toggle(p)} className={`px-2 py-0.5 rounded-full text-xs font-medium ${p.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {p.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setModal(p)} className="inline-flex items-center gap-1 text-primary text-xs font-medium hover:underline">
                        <HiOutlinePencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && <PromoModal promo={modal.id ? modal : null} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />}
    </div>
  );
}
