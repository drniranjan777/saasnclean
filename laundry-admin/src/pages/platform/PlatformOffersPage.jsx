import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlinePlus, HiOutlinePencil, HiOutlineTag } from 'react-icons/hi';
import { platformApi } from '../../api/platform';
import { errMsg } from '../../utils/billing';

const SCOPES = [
  { key: '', label: 'All' },
  { key: 'global', label: 'Platform (global)' },
  { key: 'vendor', label: 'Vendor-funded' },
];

const fmtDiscount = (o) => (o.discountType === 'flat' ? `₹${o.discountValue} off` : `${o.discountValue}% off${o.maxDiscount ? ` (max ₹${o.maxDiscount})` : ''}`);

export default function PlatformOffersPage() {
  const [offers, setOffers] = useState([]);
  const [scope, setScope] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState(null); // offer | {} (new global) | null
  const [busyId, setBusyId] = useState(null);

  const load = () => {
    setLoading(true);
    const params = {};
    if (scope) params.scope = scope;
    if (q.trim()) params.q = q.trim();
    platformApi.listOffers(params).then(setOffers).catch((e) => toast.error(errMsg(e))).finally(() => setLoading(false));
  };
  useEffect(load, [scope]);

  const toggle = async (o) => {
    setBusyId(o.id);
    try { await platformApi.updateOffer(o.id, { isActive: !o.isActive }); toast.success(o.isActive ? 'Offer paused' : 'Offer activated'); load(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusyId(null); }
  };

  return (
    <div className="max-w-6xl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">Offers</h1>
          <p className="text-sm text-gray-500">Launch platform-wide offers and moderate vendor-funded ones.</p>
        </div>
        <button onClick={() => setEdit({})} className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800">
          <HiOutlinePlus className="w-4 h-4" />New global offer
        </button>
      </div>

      <div className="flex items-center gap-2 mt-4 flex-wrap">
        {SCOPES.map((s) => (
          <button key={s.key} onClick={() => setScope(s.key)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${scope === s.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border'}`}>{s.label}</button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="flex-1 min-w-[180px]">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or title…" className="w-full px-3 py-2 border rounded-lg text-sm" />
        </form>
      </div>

      {loading ? <p className="mt-6 text-sm text-gray-400">Loading…</p> : offers.length === 0 ? <p className="mt-6 text-sm text-gray-400">No offers.</p> : (
        <div className="bg-white rounded-xl shadow-sm mt-4 overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-400 border-b"><Th>Code</Th><Th>Discount</Th><Th>Funding</Th><Th>Window</Th><Th>Usage</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.id} className="border-b last:border-b-0">
                  <Td><p className="font-medium text-slate-800">{o.code}</p><p className="text-xs text-gray-400">{o.title}</p></Td>
                  <Td className="text-slate-700">{fmtDiscount(o)}{o.minOrderAmount ? <span className="text-xs text-gray-400"> · min ₹{o.minOrderAmount}</span> : ''}{o.isNewUserOnly ? <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600">new users</span> : ''}</Td>
                  <Td>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${o.fundedBy === 'platform' ? 'bg-purple-100 text-purple-700' : 'bg-amber-100 text-amber-700'}`}>{o.fundedBy === 'platform' ? 'Platform' : (o.vendorName || 'Vendor')}</span>
                  </Td>
                  <Td className="text-xs text-gray-500">{o.validFrom ? new Date(o.validFrom).toLocaleDateString() : ''} – {o.validUntil ? new Date(o.validUntil).toLocaleDateString() : ''}</Td>
                  <Td className="text-xs text-gray-500">{o.usedCount || 0}{o.usageLimit ? ` / ${o.usageLimit}` : ''}</Td>
                  <Td><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${o.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{o.isActive ? 'active' : 'paused'}</span></Td>
                  <Td>
                    <div className="flex gap-1.5">
                      <button onClick={() => toggle(o)} disabled={busyId === o.id} className="px-2 py-1 rounded text-xs font-medium text-slate-600 hover:bg-gray-100 disabled:opacity-50">{o.isActive ? 'Pause' : 'Activate'}</button>
                      {o.fundedBy === 'platform' && <button onClick={() => setEdit(o)} className="px-2 py-1 rounded text-xs font-medium text-indigo-600 hover:bg-indigo-50 flex items-center gap-1"><HiOutlinePencil className="w-3.5 h-3.5" />Edit</button>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {edit && <OfferModal offer={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function OfferModal({ offer, onClose, onSaved }) {
  const isNew = !offer.id;
  const toDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  const [f, setF] = useState({
    code: offer.code || '', title: offer.title || '', description: offer.description || '',
    discountType: offer.discountType || 'percentage', discountValue: offer.discountValue ?? '',
    maxDiscount: offer.maxDiscount ?? '', minOrderAmount: offer.minOrderAmount ?? '',
    validFrom: toDate(offer.validFrom), validUntil: toDate(offer.validUntil),
    usageLimit: offer.usageLimit ?? '', isNewUserOnly: offer.isNewUserOnly ?? false, isActive: offer.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    if ((isNew && !f.code) || !f.title || !f.discountValue) { toast.error('Code, title and discount are required'); return; }
    setSaving(true);
    const body = {
      code: f.code.toUpperCase(), title: f.title, description: f.description,
      discountType: f.discountType, discountValue: Number(f.discountValue),
      maxDiscount: f.maxDiscount === '' ? null : Number(f.maxDiscount),
      minOrderAmount: Number(f.minOrderAmount || 0),
      validFrom: f.validFrom || undefined, validUntil: f.validUntil || undefined,
      usageLimit: f.usageLimit === '' ? null : parseInt(f.usageLimit, 10),
      isNewUserOnly: f.isNewUserOnly, isActive: f.isActive,
    };
    try {
      if (isNew) await platformApi.createOffer(body); else await platformApi.updateOffer(offer.id, body);
      toast.success(isNew ? 'Global offer created' : 'Offer updated');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <form onSubmit={submit} className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2"><HiOutlineTag className="w-5 h-5 text-purple-600" /><h2 className="text-lg font-semibold text-slate-800">{isNew ? 'New global offer' : `Edit ${offer.code}`}</h2></div>
        <p className="text-xs text-gray-500 mt-1">Platform-funded — valid at any vendor; the platform bears the discount.</p>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <In label="Code" value={f.code} onChange={(v) => set('code', v)} disabled={!isNew} placeholder="WELCOME50" />
          <In label="Title" value={f.title} onChange={(v) => set('title', v)} />
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Discount type</span>
            <select value={f.discountType} onChange={(e) => set('discountType', e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm">
              <option value="percentage">Percentage</option><option value="flat">Flat ₹</option>
            </select>
          </label>
          <In label={f.discountType === 'flat' ? 'Amount (₹)' : 'Percent'} type="number" value={f.discountValue} onChange={(v) => set('discountValue', v)} />
          {f.discountType === 'percentage' && <In label="Max discount (₹)" type="number" value={f.maxDiscount} onChange={(v) => set('maxDiscount', v)} />}
          <In label="Min order (₹)" type="number" value={f.minOrderAmount} onChange={(v) => set('minOrderAmount', v)} />
          <In label="Valid from" type="date" value={f.validFrom} onChange={(v) => set('validFrom', v)} />
          <In label="Valid until" type="date" value={f.validUntil} onChange={(v) => set('validUntil', v)} />
          <In label="Usage limit (blank = ∞)" type="number" value={f.usageLimit} onChange={(v) => set('usageLimit', v)} />
        </div>
        <div className="flex gap-4 mt-4">
          <label className="flex items-center gap-1.5 text-sm text-gray-600"><input type="checkbox" checked={f.isNewUserOnly} onChange={(e) => set('isNewUserOnly', e.target.checked)} />New users only</label>
          <label className="flex items-center gap-1.5 text-sm text-gray-600"><input type="checkbox" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} />Active</label>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

function Th({ children }) { return <th className="px-4 py-2 font-medium">{children}</th>; }
function Td({ children, className = '' }) { return <td className={`px-4 py-3 align-top ${className}`}>{children}</td>; }
function In({ label, value, onChange, type = 'text', disabled, placeholder }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      <input type={type} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:bg-gray-100 disabled:text-gray-400" />
    </label>
  );
}
