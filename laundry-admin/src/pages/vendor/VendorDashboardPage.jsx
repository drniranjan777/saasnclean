import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { vendorApi } from '../../api/vendor';
import { rupees, statusLabel, statusBadge } from '../../utils/orderStatus';
import {
  HiOutlineShoppingBag, HiOutlineClock, HiOutlineCash, HiOutlineReceiptRefund, HiChevronRight, HiOutlineCurrencyRupee,
  HiOutlineUsers, HiOutlineTruck, HiOutlineDesktopComputer, HiOutlineDeviceMobile, HiOutlineCalendar,
} from 'react-icons/hi';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

function StatCard({ to, label, value, hint, icon: Icon, tone }) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-2xl font-bold text-gray-800 mt-1">{value}</p>
          {hint && <p className="text-xs text-gray-400 mt-0.5">{hint}</p>}
        </div>
        <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${tone}`}><Icon className="w-6 h-6" /></div>
      </div>
      {to && (
        <span className="mt-2 inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-400 group-hover:text-primary transition-colors">
          View <HiChevronRight className="w-3.5 h-3.5" />
        </span>
      )}
    </>
  );
  const cls = 'group block bg-white rounded-xl shadow-sm p-5 transition-all hover:shadow-md hover:-translate-y-0.5';
  return to ? <Link to={to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

function SplitCard({ to, tone, accent, icon: Icon, title, big, sub }) {
  return (
    <Link to={to} className={`group block bg-white rounded-xl shadow-sm p-4 border-l-4 ${tone} transition-all hover:shadow-md hover:-translate-y-0.5`}>
      <div className="flex items-center justify-between mb-1">
        <span className={`flex items-center gap-2 text-xs font-medium ${accent}`}><Icon className="w-4 h-4" />{title}</span>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-400 group-hover:text-primary transition-colors">View <HiChevronRight className="w-3.5 h-3.5" /></span>
      </div>
      <p className="text-xl font-bold text-gray-800">{big}</p>
      <p className="text-xs text-gray-400">{sub}</p>
    </Link>
  );
}

export default function VendorDashboardPage() {
  const [stats, setStats] = useState(null);
  const [pos, setPos] = useState(null);
  const [balance, setBalance] = useState(null);
  const [ent, setEnt] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    Promise.all([
      vendorApi.dashboard().then((r) => r.data).catch(() => null),
      vendorApi.posStats().then((r) => r.data).catch(() => null),
      vendorApi.balance().then((r) => r.data).catch(() => null),
      vendorApi.entitlements().then((r) => r.data).catch(() => null),
    ]).then(([d, p, b, e]) => {
      if (!alive) return;
      setStats(d);
      setPos(p);
      setBalance(b);
      setEnt(e);
      setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  if (loading) return <div className="py-20 text-center text-gray-400">Loading…</div>;
  if (!stats) return <div className="py-20 text-center text-gray-500">Couldn't load the dashboard. Please try again.</div>;

  const orders = stats.orders || {};
  const statusData = Object.entries(stats.byStatus || {})
    .map(([status, count]) => ({ status, label: statusLabel(status), count }))
    .sort((a, b) => b.count - a.count);
  const week = stats.week || [];
  const hasWeek = week.some((d) => d.online || d.offline);

  // Online vs store (POS) split — mirrors the admin dashboard; derived the same way.
  const offline = pos || {};
  const onlineOrders = Math.max(0, (orders.total || 0) - (offline.totalOfflineOrders || 0));
  const onlineRevenue = Math.max(0, (stats.revenue || 0) - (offline.offlineRevenue || 0));
  const methods = [
    { key: 'cash', label: 'Cash', value: offline.paymentBreakdown?.cash || 0 },
    { key: 'upi', label: 'UPI', value: offline.paymentBreakdown?.upi || 0 },
    { key: 'card', label: 'Card', value: offline.paymentBreakdown?.card || 0 },
  ];

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Dashboard</h2>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard to="/vendor/orders" label="Total Orders" value={orders.total ?? 0} hint={`${orders.today ?? 0} today`} icon={HiOutlineShoppingBag} tone="bg-blue-50 text-blue-600" />
        <StatCard to="/vendor/orders?payment=paid" label="Total Revenue" value={rupees(stats.revenue || 0)} hint={`${stats.paidOrders ?? 0} paid orders`} icon={HiOutlineCash} tone="bg-yellow-50 text-yellow-600" />
        <StatCard to="/vendor/users" label="Total Users" value={stats.customers ?? 0} hint="customers" icon={HiOutlineUsers} tone="bg-green-50 text-green-600" />
        <StatCard to="/vendor/delivery-boys" label="Active Drivers" value={stats.drivers ?? 0} hint="delivery boys" icon={HiOutlineTruck} tone="bg-purple-50 text-purple-600" />
      </div>

      {/* Online vs store (POS) — same split as the admin dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <SplitCard to="/vendor/orders?type=online" tone="border-blue-400" accent="text-blue-600" icon={HiOutlineDeviceMobile} title="ONLINE"
          big={`${onlineOrders} orders`} sub={`${rupees(onlineRevenue)} revenue`} />
        <SplitCard to="/vendor/pos" tone="border-orange-400" accent="text-orange-600" icon={HiOutlineDesktopComputer} title="OFFLINE (POS)"
          big={`${offline.totalOfflineOrders ?? 0} orders`} sub={`${rupees(offline.offlineRevenue || 0)} revenue`} />
        <SplitCard to="/vendor/pos" tone="border-green-400" accent="text-green-600" icon={HiOutlineCalendar} title="TODAY (OFFLINE)"
          big={`${offline.todayOfflineOrders ?? 0}`} sub="orders taken at counter" />
        <SplitCard to="/vendor/orders?payment=pending" tone="border-red-400" accent="text-red-600" icon={HiOutlineClock} title="PENDING PAYMENTS"
          big={`${offline.pendingPayments ?? 0}`} sub="pay later orders" />
      </div>

      {/* Store-order payment breakdown */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        {methods.map((m) => (
          <div key={m.key} className="bg-white rounded-xl shadow-sm p-4 text-center">
            <p className="text-xs text-gray-500">{m.label}</p>
            <p className="text-lg font-bold text-gray-800">{m.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl shadow-sm p-5 mb-6">
        <h3 className="font-semibold text-gray-800 mb-4">Orders — last 7 days</h3>
        {!hasWeek ? (
          <p className="text-sm text-gray-400 py-10 text-center">No orders in the last 7 days.</p>
        ) : (
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={week} margin={{ top: 8, right: 8, left: -16, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="online" name="Online" stackId="a" fill="#00857A" radius={[0, 0, 0, 0]} />
                <Bar dataKey="offline" name="Store" stackId="a" fill="#F5A623" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <h3 className="font-semibold text-gray-800">Orders by status</h3>
            <p className="text-xs text-gray-400 inline-flex items-center gap-1">
              <HiOutlineClock className="w-3.5 h-3.5" />{orders.pending ?? 0} active
              <span className="mx-1 text-gray-300">·</span>
              <HiOutlineReceiptRefund className="w-3.5 h-3.5" />{stats.refunds?.count ?? 0} refunds ({rupees(stats.refunds?.amount || 0)})
            </p>
          </div>
          {statusData.length === 0 ? (
            <p className="text-sm text-gray-400 py-10 text-center">No orders yet.</p>
          ) : (
            <div style={{ width: '100%', height: 280 }}>
              <ResponsiveContainer>
                <BarChart data={statusData} margin={{ top: 8, right: 8, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={70} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Orders" fill="#00857A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl shadow-sm p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-gray-800">Balance</h3>
            <HiOutlineCurrencyRupee className="w-5 h-5 text-primary" />
          </div>
          {balance ? (
            <div className="space-y-3">
              <BalanceRow label="Available" value={balance.available} strong />
              <BalanceRow label="Pending (in hold)" value={balance.pending} />
              <BalanceRow label="Reserved (requested)" value={balance.reserved} />
              <BalanceRow label="Paid out" value={balance.paid} />
            </div>
          ) : (
            <p className="text-sm text-gray-400">Balance unavailable.</p>
          )}
          <Link to="/vendor/finance" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Finance & payouts <HiChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {ent && ent.planCode && <PlanCard ent={ent} />}
    </div>
  );
}

const PLAN_USAGE = [
  { use: 'stores', lim: 'maxStores', label: 'Stores' },
  { use: 'staff', lim: 'maxStaff', label: 'Staff' },
  { use: 'promos', lim: 'maxPromos', label: 'Promotions' },
  { use: 'ordersThisMonth', lim: 'maxOrdersPerMonth', label: 'Orders this month' },
];
function PlanCard({ ent }) {
  const limits = ent.limits || {};
  const usage = ent.usage || {};
  return (
    <div className="bg-white rounded-xl shadow-sm p-5 mt-6">
      <h3 className="font-semibold text-gray-800 mb-4">Your plan <span className="ml-1 text-xs font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">{ent.planCode}</span></h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {PLAN_USAGE.map((r) => {
          const used = usage[r.use] ?? 0;
          const limit = ent.unlimited ? null : limits[r.lim];
          const unlimited = limit === null || limit === undefined;
          const over = !unlimited && used >= limit;
          const pct = unlimited ? 8 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
          return (
            <div key={r.use}>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-gray-500">{r.label}</span>
                <span className={`font-semibold ${over ? 'text-rose-600' : 'text-gray-700'}`}>{used}<span className="text-gray-400"> / {unlimited ? '∞' : limit}</span></span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                <div className={`h-full ${over ? 'bg-rose-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {PLAN_USAGE.some((r) => !ent.unlimited && limits[r.lim] != null && (usage[r.use] ?? 0) >= limits[r.lim]) && (
        <p className="mt-4 text-xs text-rose-600">You've hit a plan limit. Contact the platform to upgrade for more capacity.</p>
      )}
    </div>
  );
}

function BalanceRow({ label, value, strong }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-gray-500">{label}</span>
      <span className={strong ? 'text-lg font-bold text-secondary' : 'text-sm font-medium text-gray-700'}>{rupees(value || 0)}</span>
    </div>
  );
}
