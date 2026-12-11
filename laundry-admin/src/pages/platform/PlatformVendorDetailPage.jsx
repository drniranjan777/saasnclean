import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  HiOutlineArrowLeft, HiOutlineClipboardCopy, HiOutlineOfficeBuilding, HiOutlineUsers,
  HiOutlineClipboardList, HiOutlineCurrencyRupee, HiOutlineKey,
} from 'react-icons/hi';
import { platformApi, inr, vendorStatusBadge, LIMIT_KEYS } from '../../api/platform';
import { errMsg, rupee } from '../../utils/billing';

export default function PlatformVendorDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [v, setV] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(null); // { owner, tempPassword, inviteSent }
  const [assigning, setAssigning] = useState(false);

  const load = () => {
    setLoading(true);
    platformApi.getVendor(id)
      .then(setV)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  };
  useEffect(load, [id]);

  const act = async (fn, label) => {
    setBusy(true);
    try { await fn(id); toast.success(label); load(); }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  };

  const doReset = async () => {
    setBusy(true);
    try { const d = await platformApi.resetVendorOwner(id); setReset(d); toast.success('Owner password reset'); }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  };

  if (loading) return <p className="text-sm text-gray-400">Loading…</p>;
  if (!v) return <p className="text-sm text-red-600">Vendor not found. <Link to="/platform/vendors" className="text-indigo-600">Back</Link></p>;

  return (
    <div className="max-w-5xl">
      <button onClick={() => navigate('/platform/vendors')} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-3">
        <HiOutlineArrowLeft className="w-4 h-4" />All vendors
      </button>

      <div className="bg-white rounded-xl shadow-sm p-5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-slate-800">{v.name}</h1>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${vendorStatusBadge(v.status)}`}>{v.status}</span>
          </div>
          <p className="text-sm text-gray-400 mt-0.5">Code {v.code}{v.legalName ? ` · ${v.legalName}` : ''}</p>
          <p className="text-sm text-gray-500 mt-1">
            {v.email || 'no email'}{v.phone ? ` · ${v.phone}` : ''} · Commission {v.commissionPercent != null ? `${v.commissionPercent}%` : 'platform default'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {v.status === 'pending' && <ActionBtn onClick={() => act(platformApi.approveVendor, 'Vendor approved')} disabled={busy} tone="green">Approve</ActionBtn>}
          {(v.status === 'active' || v.status === 'pending') && <ActionBtn onClick={() => act(platformApi.suspendVendor, 'Vendor suspended')} disabled={busy} tone="red">Suspend</ActionBtn>}
          {v.status === 'suspended' && <ActionBtn onClick={() => act(platformApi.reactivateVendor, 'Vendor reactivated')} disabled={busy} tone="green">Reactivate</ActionBtn>}
          <ActionBtn onClick={doReset} disabled={busy} tone="slate"><HiOutlineKey className="w-4 h-4" />Reset owner</ActionBtn>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
        <Stat icon={HiOutlineOfficeBuilding} label="Stores" value={v.counts?.stores ?? 0} />
        <Stat icon={HiOutlineClipboardList} label="Orders" value={v.counts?.orders ?? 0} />
        <Stat icon={HiOutlineUsers} label="Staff" value={v.counts?.staff ?? 0} />
        <Stat icon={HiOutlineCurrencyRupee} label="Available balance" value={inr(v.balance?.availablePaise)} />
      </div>

      <div className="bg-white rounded-xl shadow-sm p-5 mt-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm font-semibold text-slate-700">Subscription plan</p>
          <ActionBtn onClick={() => setAssigning(true)} disabled={busy} tone="slate">{v.subscription ? 'Change plan' : 'Assign plan'}</ActionBtn>
        </div>
        {v.subscription ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div><span className="text-gray-400">Plan</span> <strong className="text-slate-800">{v.subscription.plan?.name}</strong> <span className="text-xs text-gray-400">({v.subscription.plan?.code})</span></div>
            <div><span className="text-gray-400">Status</span> <span className="px-2 py-0.5 rounded-full text-xs font-medium capitalize bg-gray-100 text-gray-600">{v.subscription.status}</span></div>
            <div><span className="text-gray-400">Cycle</span> <span className="text-slate-700 capitalize">{v.subscription.billingCycle}</span></div>
            <div><span className="text-gray-400">Commission</span> <span className="text-slate-700">{v.subscription.commissionPercentSnapshot ?? v.subscription.plan?.commissionPercent}%</span></div>
            {(v.subscription.payoutCadenceSnapshot || v.subscription.plan?.payoutCadence) && <div><span className="text-gray-400">Payouts</span> <span className="text-slate-700 capitalize">{v.subscription.payoutCadenceSnapshot || v.subscription.plan?.payoutCadence}</span></div>}
            {v.subscription.trialEndsAt && new Date(v.subscription.trialEndsAt) > new Date() && (
              <div><span className="text-gray-400">Trial ends</span> <span className="text-slate-700">{new Date(v.subscription.trialEndsAt).toLocaleDateString()}</span></div>
            )}
            {v.subscription.currentPeriodEnd && (
              <div><span className="text-gray-400">Renews</span> <span className="text-slate-700">{new Date(v.subscription.currentPeriodEnd).toLocaleDateString()}</span></div>
            )}
          </div>
        ) : <p className="mt-2 text-sm text-gray-400">No plan assigned — this vendor uses the platform-default commission.</p>}
        {v.entitlements && <UsageGrid ent={v.entitlements} />}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Panel title="Stores">
          {v.stores?.length ? v.stores.map((s) => (
            <Row key={s.id} main={s.name} sub={`${s.code}${s.city ? ` · ${s.city}` : ''}`} tag={s.isActive ? 'active' : 'inactive'} />
          )) : <Empty>No stores yet.</Empty>}
        </Panel>

        <Panel title="Staff">
          {v.staff?.length ? v.staff.map((s) => (
            <Row key={s.id} main={s.name || s.email} sub={`${s.role}${s.email ? ` · ${s.email}` : ''}`} tag={s.isActive ? 'active' : 'inactive'} />
          )) : <Empty>No staff yet.</Empty>}
        </Panel>

        <Panel title="Recent orders">
          {v.recentOrders?.length ? v.recentOrders.map((o) => (
            <Row key={o.id} main={`#${o.orderNumber}`} sub={o.created_at ? new Date(o.created_at).toLocaleDateString() : ''} tag={o.status} right={rupee(o.total)} />
          )) : <Empty>No orders yet.</Empty>}
        </Panel>

        <Panel title="Finance">
          <div className="grid grid-cols-2 gap-2 text-sm px-4 py-2">
            <Money label="Pending" paise={v.balance?.pendingPaise} />
            <Money label="Available" paise={v.balance?.availablePaise} />
            <Money label="Reserved" paise={v.balance?.reservedPaise} />
            <Money label="Paid out" paise={v.balance?.paidPaise} />
          </div>
          <div className="border-t mt-1">
            {v.recentWithdrawals?.length ? v.recentWithdrawals.map((w) => (
              <Row key={w.id} main={inr(w.amountPaise)} sub={w.created_at ? new Date(w.created_at).toLocaleDateString() : ''} tag={w.status} />
            )) : <Empty>No withdrawals yet.</Empty>}
          </div>
        </Panel>
      </div>

      {assigning && (
        <AssignPlanModal
          vendorId={id}
          current={v.subscription}
          onClose={() => setAssigning(false)}
          onSaved={() => { setAssigning(false); load(); }}
        />
      )}

      {reset && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={() => setReset(null)}>
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-slate-800">Owner password reset</h2>
            <div className="mt-3 bg-slate-50 rounded-lg p-4 text-sm space-y-1">
              <p><span className="text-gray-400">Email:</span> <strong>{reset.owner.email}</strong></p>
              <div className="flex items-center gap-2">
                <span className="text-gray-400">Temp password:</span>
                <code className="px-2 py-0.5 bg-white border rounded font-mono">{reset.tempPassword}</code>
                <button onClick={() => { navigator.clipboard?.writeText(reset.tempPassword); toast.success('Copied'); }} className="text-indigo-600"><HiOutlineClipboardCopy className="w-4 h-4" /></button>
              </div>
              <p className="text-xs text-gray-400 pt-1">{reset.inviteSent ? 'An email was sent.' : 'Email is not configured — relay manually.'}</p>
            </div>
            <div className="flex justify-end mt-4">
              <button onClick={() => setReset(null)} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800">Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const TONE = { green: 'bg-green-600 hover:bg-green-700 text-white', red: 'bg-red-600 hover:bg-red-700 text-white', slate: 'bg-slate-200 hover:bg-slate-300 text-slate-700' };
function ActionBtn({ onClick, disabled, tone, children }) {
  return <button onClick={onClick} disabled={disabled} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-50 ${TONE[tone]}`}>{children}</button>;
}
function Stat({ icon: Icon, label, value }) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center"><Icon className="w-5 h-5" /></div>
      <p className="text-xl font-bold text-slate-800 mt-2 truncate">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  );
}
function Panel({ title, children }) {
  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      <p className="px-4 py-2.5 text-sm font-semibold text-slate-700 border-b">{title}</p>
      <div className="max-h-72 overflow-y-auto">{children}</div>
    </div>
  );
}
function Row({ main, sub, tag, right }) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b last:border-b-0 text-sm">
      <div className="min-w-0"><p className="font-medium text-slate-800 truncate">{main}</p><p className="text-xs text-gray-400 truncate">{sub}</p></div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {right && <span className="text-slate-700">{right}</span>}
        {tag && <span className="px-2 py-0.5 rounded-full text-[11px] font-medium capitalize bg-gray-100 text-gray-600">{String(tag).replace(/_/g, ' ')}</span>}
      </div>
    </div>
  );
}
function Money({ label, paise }) {
  return <div className="flex items-center justify-between"><span className="text-gray-400">{label}</span><span className="font-medium text-slate-800">{inr(paise)}</span></div>;
}
function Empty({ children }) { return <p className="px-4 py-4 text-sm text-gray-400">{children}</p>; }

const USAGE_ROWS = [
  { use: 'stores', lim: 'maxStores', label: 'Stores' },
  { use: 'staff', lim: 'maxStaff', label: 'Staff' },
  { use: 'promos', lim: 'maxPromos', label: 'Promotions' },
  { use: 'ordersThisMonth', lim: 'maxOrdersPerMonth', label: 'Orders / month' },
];
function UsageGrid({ ent }) {
  const limits = ent.limits || {};
  const usage = ent.usage || {};
  return (
    <div className="mt-4 pt-4 border-t grid grid-cols-2 sm:grid-cols-4 gap-3">
      {USAGE_ROWS.map((r) => {
        const used = usage[r.use] ?? 0;
        const limit = ent.unlimited ? null : limits[r.lim];
        const unlimited = limit === null || limit === undefined;
        const over = !unlimited && used >= limit;
        const pct = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
        return (
          <div key={r.use}>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-gray-400">{r.label}</span>
              <span className={`font-medium ${over ? 'text-red-600' : 'text-slate-700'}`}>{used}<span className="text-gray-400"> / {unlimited ? '∞' : limit}</span></span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <div className={`h-full ${over ? 'bg-red-500' : 'bg-slate-700'}`} style={{ width: unlimited ? '8%' : `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AssignPlanModal({ vendorId, current, onClose, onSaved }) {
  const [plans, setPlans] = useState(null);
  const [planId, setPlanId] = useState(current?.plan?.id || '');
  const [billingCycle, setCycle] = useState(current?.billingCycle || 'monthly');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    platformApi.listPlans()
      .then((all) => {
        const active = all.filter((p) => p.isActive);
        setPlans(active);
        if (!planId && active[0]) setPlanId(active[0].id);
      })
      .catch((e) => toast.error(errMsg(e)));
  }, []);

  const submit = async () => {
    if (!planId) { toast.error('Pick a plan'); return; }
    setSaving(true);
    try { await platformApi.assignPlan(vendorId, { planId, billingCycle }); toast.success('Plan assigned'); onSaved(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const selected = plans?.find((p) => p.id === planId);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-slate-800">{current ? 'Change plan' : 'Assign plan'}</h2>
        {plans === null ? <p className="mt-3 text-sm text-gray-400">Loading plans…</p> : (
          <>
            <label className="block mt-4">
              <span className="block text-xs font-medium text-gray-600 mb-1">Plan</span>
              <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400">
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.commissionPercent}% · {inr(p.priceMonthlyPaise)}/mo</option>)}
              </select>
            </label>
            <label className="block mt-3">
              <span className="block text-xs font-medium text-gray-600 mb-1">Billing cycle</span>
              <select value={billingCycle} onChange={(e) => setCycle(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400">
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
            {selected && (
              <p className="mt-3 text-xs text-gray-500">
                Sets commission to <strong>{selected.commissionPercent}%</strong>
                {selected.trialDays ? ` · ${selected.trialDays}-day trial` : ''}. Applies to future settlements.
              </p>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
              <button onClick={submit} disabled={saving} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50">{saving ? 'Saving…' : 'Assign'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
