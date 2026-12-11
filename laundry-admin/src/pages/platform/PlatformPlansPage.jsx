import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlinePlus, HiOutlinePencil, HiOutlineUsers } from 'react-icons/hi';
import { platformApi, inr, LIMIT_KEYS } from '../../api/platform';
import { errMsg } from '../../utils/billing';

const FEATURES = [
  { key: 'analytics', label: 'Analytics' },
  { key: 'prioritySupport', label: 'Priority support' },
  { key: 'sponsoredListings', label: 'Sponsored listings' },
];

export default function PlatformPlansPage() {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState(null); // plan object, or {} for new, or null

  const load = () => {
    setLoading(true);
    platformApi.listPlans().then(setPlans).catch((e) => toast.error(errMsg(e))).finally(() => setLoading(false));
  };
  useEffect(load, []);

  const limitText = (v) => (v === null || v === undefined ? '∞' : v);

  return (
    <div className="max-w-6xl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">Subscription Plans</h1>
          <p className="text-sm text-gray-500">Tiers vendors subscribe to — price, commission and usage limits.</p>
        </div>
        <button onClick={() => setEdit({})} className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800">
          <HiOutlinePlus className="w-4 h-4" />New plan
        </button>
      </div>

      {loading ? <p className="mt-6 text-sm text-gray-400">Loading…</p> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
          {plans.map((p) => (
            <div key={p.id} className={`bg-white rounded-xl shadow-sm p-5 border ${p.isActive ? 'border-transparent' : 'border-dashed border-gray-300 opacity-70'}`}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold text-slate-800">{p.name}</p>
                  <p className="text-xs text-gray-400">{p.code}{p.isInternal ? ' · internal' : ''}</p>
                </div>
                <button onClick={() => setEdit(p)} className="text-gray-400 hover:text-slate-700"><HiOutlinePencil className="w-4 h-4" /></button>
              </div>
              <p className="text-2xl font-bold text-slate-800 mt-3">{inr(p.priceMonthlyPaise)}<span className="text-sm font-normal text-gray-400">/mo</span></p>
              <p className="text-xs text-gray-500">{inr(p.priceYearlyPaise)}/yr · {p.commissionPercent}% commission{p.trialDays ? ` · ${p.trialDays}-day trial` : ''}</p>
              <p className="text-xs text-gray-400 mt-0.5">Payout {p.payoutCadence}{p.minPayoutPaise ? ` · min ${inr(p.minPayoutPaise)}` : ''}</p>
              <div className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
                {LIMIT_KEYS.map((l) => (
                  <div key={l.key} className="flex justify-between"><span className="text-gray-400">{l.label}</span><span className="font-medium text-slate-700">{limitText(p.limits?.[l.key])}</span></div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-3 pt-3 border-t text-xs text-gray-500">
                <span className="flex items-center gap-1"><HiOutlineUsers className="w-3.5 h-3.5" />{p.vendorCount} vendor{p.vendorCount === 1 ? '' : 's'}</span>
                <span className={`px-2 py-0.5 rounded-full font-medium ${p.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{p.isActive ? 'active' : 'inactive'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && <PlanModal plan={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function PlanModal({ plan, onClose, onSaved }) {
  const isNew = !plan.id;
  const [f, setF] = useState({
    name: plan.name || '', code: plan.code || '',
    priceMonthly: plan.priceMonthlyPaise != null ? plan.priceMonthlyPaise / 100 : '',
    priceYearly: plan.priceYearlyPaise != null ? plan.priceYearlyPaise / 100 : '',
    commissionPercent: plan.commissionPercent ?? '', trialDays: plan.trialDays ?? 0,
    payoutCadence: plan.payoutCadence || 'weekly',
    minPayout: plan.minPayoutPaise != null ? plan.minPayoutPaise / 100 : '',
    limits: { ...(plan.limits || {}) }, features: { ...(plan.features || {}) },
    isActive: plan.isActive ?? true, isPublic: plan.isPublic ?? true,
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setLimit = (k, v) => setF((s) => ({ ...s, limits: { ...s.limits, [k]: v === '' ? null : Math.max(0, parseInt(v, 10) || 0) } }));
  const setFeat = (k, v) => setF((s) => ({ ...s, features: { ...s.features, [k]: v } }));

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name || (isNew && !f.code)) { toast.error('Name and code are required'); return; }
    setSaving(true);
    const body = {
      name: f.name, code: f.code.toUpperCase(),
      priceMonthlyPaise: Math.round(Number(f.priceMonthly || 0) * 100),
      priceYearlyPaise: Math.round(Number(f.priceYearly || 0) * 100),
      commissionPercent: Number(f.commissionPercent || 0),
      trialDays: Number(f.trialDays || 0),
      payoutCadence: f.payoutCadence,
      minPayoutPaise: Math.round(Number(f.minPayout || 0) * 100),
      limits: f.limits, features: f.features, isActive: f.isActive, isPublic: f.isPublic,
    };
    try {
      if (isNew) await platformApi.createPlan(body); else await platformApi.updatePlan(plan.id, body);
      toast.success(isNew ? 'Plan created' : 'Plan updated');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <form onSubmit={submit} className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-slate-800">{isNew ? 'New plan' : `Edit ${plan.name}`}</h2>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <In label="Name" value={f.name} onChange={(v) => set('name', v)} />
          <In label="Code" value={f.code} onChange={(v) => set('code', v)} disabled={!isNew} placeholder="STARTER" />
          <In label="Price / month (₹)" type="number" value={f.priceMonthly} onChange={(v) => set('priceMonthly', v)} />
          <In label="Price / year (₹)" type="number" value={f.priceYearly} onChange={(v) => set('priceYearly', v)} />
          <In label="Commission %" type="number" value={f.commissionPercent} onChange={(v) => set('commissionPercent', v)} />
          <In label="Trial days" type="number" value={f.trialDays} onChange={(v) => set('trialDays', v)} />
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Payout cadence</span>
            <select value={f.payoutCadence} onChange={(e) => set('payoutCadence', e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400">
              <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
            </select>
          </label>
          <In label="Min payout (₹)" type="number" value={f.minPayout} onChange={(v) => set('minPayout', v)} />
        </div>
        <p className="mt-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Limits (blank = unlimited)</p>
        <div className="grid grid-cols-2 gap-3 mt-2">
          {LIMIT_KEYS.map((l) => (
            <In key={l.key} label={l.label} type="number" value={f.limits[l.key] ?? ''} onChange={(v) => setLimit(l.key, v)} />
          ))}
        </div>
        <p className="mt-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Features</p>
        <div className="flex flex-wrap gap-3 mt-2">
          {FEATURES.map((ft) => (
            <label key={ft.key} className="flex items-center gap-1.5 text-sm text-gray-600">
              <input type="checkbox" checked={!!f.features[ft.key]} onChange={(e) => setFeat(ft.key, e.target.checked)} />{ft.label}
            </label>
          ))}
        </div>
        <div className="flex gap-4 mt-4">
          <label className="flex items-center gap-1.5 text-sm text-gray-600"><input type="checkbox" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} />Active</label>
          <label className="flex items-center gap-1.5 text-sm text-gray-600"><input type="checkbox" checked={f.isPublic} onChange={(e) => set('isPublic', e.target.checked)} />Public</label>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

function In({ label, value, onChange, type = 'text', disabled, placeholder }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      <input type={type} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:bg-gray-100 disabled:text-gray-400" />
    </label>
  );
}
