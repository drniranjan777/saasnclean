import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineOfficeBuilding, HiOutlineCurrencyRupee, HiOutlineCash, HiOutlineReceiptTax,
  HiOutlineTicket, HiOutlineClock, HiChevronRight,
} from 'react-icons/hi';
import { platformApi, inr } from '../../api/platform';
import { errMsg } from '../../utils/billing';

export default function PlatformOverviewPage() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    platformApi.reportOverview()
      .then((x) => { if (alive) setD(x); })
      .catch((e) => { if (alive) setError(errMsg(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="max-w-6xl">
      <h1 className="text-xl font-semibold text-slate-800">Platform dashboard</h1>
      <p className="text-sm text-gray-500 mt-1">Marketplace health across every vendor — GMV, commission, subscriptions and payouts.</p>

      {loading && <p className="mt-6 text-sm text-gray-400">Loading…</p>}
      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {d && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
            <Kpi icon={HiOutlineCurrencyRupee} tone="text-indigo-700 bg-indigo-100" label="GMV (all time)" value={inr(d.gmv.allTimePaise)} hint={`${inr(d.gmv.last30Paise)} last 30d · ${d.gmv.orders} orders`} />
            <Kpi icon={HiOutlineReceiptTax} tone="text-green-700 bg-green-100" label="Commission earned" value={inr(d.commissionEarnedPaise)} />
            <Kpi icon={HiOutlineCash} tone="text-sky-700 bg-sky-100" label="Subscription MRR" value={inr(d.subscriptions.mrrPaise)} hint={`${inr(d.subscriptions.arrPaise)} ARR · ${d.subscriptions.payingCount} paying`} />
            <Kpi icon={HiOutlineTicket} tone="text-purple-700 bg-purple-100" label="Platform offer cost" value={inr(d.offerCostPaise)} />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
            <Kpi icon={HiOutlineOfficeBuilding} tone="text-slate-700 bg-slate-100" label="Vendors" value={d.vendors.total} hint={`${d.vendors.active} active · ${d.vendors.pending} pending · ${d.vendors.suspended} suspended`} to="/platform/vendors" />
            <Kpi icon={HiOutlineCash} tone="text-amber-700 bg-amber-100" label="Owed to vendors" value={inr(d.payouts.outstandingPaise)} hint={`${inr(d.payouts.paidPaise)} paid out`} to="/platform/finance" />
            <Kpi icon={HiOutlineClock} tone="text-rose-700 bg-rose-100" label="Pending withdrawals" value={d.payouts.pendingCount} hint={inr(d.payouts.pendingPaise)} to="/platform/finance" />
            <Kpi icon={HiOutlineReceiptTax} tone="text-teal-700 bg-teal-100" label="Net to platform" value={inr(d.commissionEarnedPaise - d.offerCostPaise)} hint="commission − offer cost" />
          </div>

          <div className="mt-6 bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b">
              <h2 className="text-sm font-semibold text-slate-700">Top vendors by GMV</h2>
              <Link to="/platform/reports" className="text-xs font-medium text-indigo-600 hover:underline flex items-center gap-0.5">Full report <HiChevronRight className="w-3.5 h-3.5" /></Link>
            </div>
            {d.topVendors.length === 0 ? <p className="px-5 py-6 text-sm text-gray-400">No settled orders yet.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-400 border-b"><th className="px-5 py-2 font-medium">Vendor</th><th className="px-5 py-2 font-medium">GMV</th><th className="px-5 py-2 font-medium">Commission</th><th className="px-5 py-2 font-medium">Orders</th></tr></thead>
                <tbody>
                  {d.topVendors.map((v) => (
                    <tr key={v.vendorId} className="border-b last:border-b-0">
                      <td className="px-5 py-2.5"><Link to={`/platform/vendors/${v.vendorId}`} className="font-medium text-slate-800 hover:text-indigo-600">{v.name}</Link></td>
                      <td className="px-5 py-2.5 text-slate-700">{inr(v.gmvPaise)}</td>
                      <td className="px-5 py-2.5 text-gray-500">{inr(v.commissionPaise)}</td>
                      <td className="px-5 py-2.5 text-gray-500">{v.orders}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ icon: Icon, tone, label, value, hint, to }) {
  const body = (
    <>
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${tone}`}><Icon className="w-5 h-5" /></div>
      <p className="text-xl font-bold text-slate-800 mt-3 truncate">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
      {hint && <p className="text-[11px] text-gray-400 mt-0.5">{hint}</p>}
    </>
  );
  const cls = 'bg-white rounded-xl shadow-sm p-4 block';
  return to ? <Link to={to} className={`${cls} hover:shadow-md transition-shadow`}>{body}</Link> : <div className={cls}>{body}</div>;
}
