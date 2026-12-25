import { useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineCheckCircle, HiOutlineLockClosed, HiOutlineRefresh } from 'react-icons/hi';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useSubscription } from '../context/SubscriptionContext';
import { errMsg } from '../utils/billing';
import { payWithRazorpay } from '../utils/razorpay';
import { _loc, tServer } from '../i18n';

const price = (p, value = p.price ?? p.amount) => `${p.symbol}${Number(value).toLocaleString(_loc, { minimumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(_loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/** Your subscription (owner): until when it runs, Monthly or Yearly, and what was paid. Also the lock screen's page. */
export default function SubscriptionPage() {
  const { sub, accept } = useSubscription();
  const { user } = useAuth();
  const [busy, setBusy] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false); // paid, but the server has not said so yet

  if (!sub) return <p className="text-gray-400 text-center py-12">Loading…</p>;

  const renew = async (plan) => {
    setBusy(plan.period);
    try {
      const order = (await api.post('/admin/store-subscription/order', { period: plan.period })).data;
      const paid = await payWithRazorpay({ order, description: plan.period === 'yearly' ? 'Yearly subscription' : 'Monthly subscription', user });
      if (!paid) return;
      setUnconfirmed(true);
      const res = await api.post('/admin/store-subscription/verify', paid);
      setUnconfirmed(false);
      accept(res.data);
      toast.success(res.message, { duration: 6000 });
    } catch (err) { toast.error(errMsg(err), { duration: 8000 }); } finally { setBusy(''); }
  };
  const check = async () => {
    setBusy('check');
    try {
      const res = await api.post('/admin/store-subscription/check');
      accept(res.data);
      if (!res.data.locked) setUnconfirmed(false);
      toast.success(res.message, { duration: 8000 });
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(''); }
  };

  const plans = sub.plans || [];
  const monthly = plans.find((p) => p.period === 'monthly');
  const yearly = plans.find((p) => p.period === 'yearly');
  const saving = monthly && yearly && monthly.currency === yearly.currency ? Math.round((1 - yearly.price / (monthly.price * 12)) * 100) : 0;
  const status = {
    ended: ['Ended', 'bg-red-100 text-red-700'], trial: ['Free trial', 'bg-amber-100 text-amber-800'], active: ['Active', 'bg-green-100 text-green-700'], off: ['No end date', 'bg-slate-100 text-slate-600'],
  }[sub.status];

  return (
    <div className="max-w-5xl space-y-5">
      {sub.locked ? (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex gap-4">
          <HiOutlineLockClosed className="w-8 h-8 flex-shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-bold text-red-800">Your subscription has ended</h1>
            <p className="text-sm text-red-800 mt-1">It ended on {day(sub.endsOn)}. Choose a plan below to continue: everything opens again as soon as the payment is done. Your orders, customers and settings are all safe.</p>
          </div>
        </div>
      ) : (
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Your subscription</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600">
            <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${status[1]}`}>{status[0]}</span>
            {sub.endsOn && <span>Runs until {day(sub.endsOn)}</span>}
            {sub.status === 'off' && <span>There is nothing to renew right now.</span>}
          </div>
        </div>
      )}

      {unconfirmed && (
        <div role="status" className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900 flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[14rem]">Your payment is being confirmed. Please don't pay again: check in a minute.</p>
          <button type="button" onClick={check} disabled={!!busy} className="px-3 py-1.5 bg-amber-600 text-white rounded-lg font-medium disabled:opacity-50">Check payment</button>
        </div>
      )}

      {sub.status !== 'off' && (
        <>
          {plans.length === 0 ? <p className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-600">No plans are on sale right now. Please contact support to renew.</p> : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {plans.map((p) => (
                <section key={p.period} className={`bg-white rounded-2xl border p-6 flex flex-col ${p.period === 'yearly' ? 'border-primary ring-1 ring-primary' : 'border-slate-200'}`}>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-secondary">{p.period === 'yearly' ? 'Yearly' : 'Monthly'}</h3>
                    {p.period === 'yearly' && saving > 0 && <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-semibold">Save {saving}%</span>}
                  </div>
                  <p className="mt-3 text-3xl font-bold text-secondary"><bdi>{price(p)}</bdi> <span className="text-sm font-normal text-slate-500">{p.period === 'yearly' ? 'for one year' : 'for one month'}</span></p>
                  {p.taxPercent > 0 && <p className="mt-1 text-sm text-slate-600">Plus {p.taxPercent}% {p.taxName}: you pay <b><bdi>{price(p, p.total)}</bdi></b></p>}
                  {p.description && <p className="mt-2 text-sm text-slate-600 whitespace-pre-line">{p.description}</p>}
                  <div className="flex-1" />
                  <button type="button" onClick={() => renew(p)} disabled={!!busy || !sub.canPayOnline} className="mt-5 w-full py-2.5 bg-primary text-white rounded-xl font-semibold hover:bg-primary-dark disabled:opacity-50">
                    {busy === p.period ? 'Please wait…' : sub.status === 'active' ? 'Renew' : 'Choose and pay'}
                  </button>
                </section>
              ))}
            </div>
          )}
          {!sub.canPayOnline && plans.length > 0 && <p className="text-sm text-amber-800">Online payment is not set up yet. Please contact support to renew.</p>}
          {!sub.locked && <p className="text-sm text-slate-500 flex items-center gap-1.5"><HiOutlineCheckCircle className="w-4 h-4 text-primary" aria-hidden="true" />Renewing early loses nothing: the new time is added after your current end date.</p>}
          {!unconfirmed && <button type="button" onClick={check} disabled={!!busy} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline disabled:opacity-50"><HiOutlineRefresh className="w-4 h-4" aria-hidden="true" />I have paid, check again</button>}
        </>
      )}

      {sub.payments?.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <h3 className="px-4 pt-4 pb-2 font-semibold text-secondary">Your payments</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500 border-b"><th className="px-4 py-2 font-medium">Paid on</th><th className="px-4 py-2 font-medium">Plan</th><th className="px-4 py-2 font-medium">Amount</th><th className="px-4 py-2 font-medium">Valid until</th><th className="px-4 py-2 font-medium">Reference</th></tr></thead>
            <tbody>
              {sub.payments.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="px-4 py-2.5">{new Date(p.paidAt).toLocaleDateString(_loc, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  <td className="px-4 py-2.5">{{ yearly: 'Yearly', monthly: 'Monthly' }[p.period] || tServer(p.label)}</td>
                  <td className="px-4 py-2.5"><bdi>{price(p)}</bdi></td>
                  <td className="px-4 py-2.5">{day(p.to)}</td>
                  <td className="px-4 py-2.5 text-slate-500"><bdi>{p.reference || p.note || '—'}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
