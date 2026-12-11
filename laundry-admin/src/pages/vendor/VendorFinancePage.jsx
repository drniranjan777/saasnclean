import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { vendorApi } from '../../api/vendor';
import { rupees, formatDateTime } from '../../utils/orderStatus';
import { errMsg } from '../../utils/billing';
import { HiOutlineInformationCircle } from 'react-icons/hi';

const WD_BADGE = {
  requested: 'bg-gray-100 text-gray-600',
  reserved: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-700',
  processing: 'bg-indigo-100 text-indigo-700',
  paid: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  failed: 'bg-red-100 text-red-700',
  reversed: 'bg-gray-200 text-gray-600',
};
const wdLabel = (s) => (s || '').replace(/\b\w/g, (c) => c.toUpperCase());

function BalanceTile({ label, value, tone, hint }) {
  return (
    <div className={`rounded-xl p-5 ${tone}`}>
      <p className="text-sm opacity-80">{label}</p>
      <p className="text-2xl font-bold mt-1">{rupees(value || 0)}</p>
      {hint && <p className="text-xs opacity-70 mt-0.5">{hint}</p>}
    </div>
  );
}

export default function VendorFinancePage() {
  const [balance, setBalance] = useState(null);
  const [commission, setCommission] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    const [b, w] = await Promise.all([
      vendorApi.balance().then((r) => r.data).catch(() => null),
      vendorApi.withdrawals().then((r) => r.data).catch(() => []),
    ]);
    setBalance(b);
    setWithdrawals(Array.isArray(w) ? w : []);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([
      refresh(),
      vendorApi.me().then((r) => r.data?.vendor?.commissionPercent).catch(() => null),
    ]).then(([, c]) => { if (alive) { setCommission(c); setLoading(false); } });
    return () => { alive = false; };
  }, [refresh]);

  const available = Number(balance?.available || 0);

  const submit = async (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) { toast.error('Enter an amount greater than zero'); return; }
    if (value > available) { toast.error('Amount exceeds your available balance'); return; }
    setSubmitting(true);
    try {
      await vendorApi.requestWithdrawal({ amount: value, note: note.trim() || undefined });
      toast.success('Payout requested');
      setAmount(''); setNote('');
      await refresh();
    } catch (err) {
      toast.error(errMsg(err, 'Could not request the payout'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="py-20 text-center text-gray-400">Loading…</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-800">Finance &amp; Payouts</h2>
        {commission != null && <span className="text-sm text-gray-500">Commission: <span className="font-semibold text-secondary">{Number(commission)}%</span></span>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <BalanceTile label="Available" value={balance?.available} tone="bg-primary/10 text-secondary" hint="ready to withdraw" />
        <BalanceTile label="Pending" value={balance?.pending} tone="bg-amber-50 text-amber-700" hint="in settlement hold" />
        <BalanceTile label="Reserved" value={balance?.reserved} tone="bg-blue-50 text-blue-700" hint="requested payouts" />
        <BalanceTile label="Paid out" value={balance?.paid} tone="bg-green-50 text-green-700" hint="lifetime" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="font-semibold text-gray-800 mb-3">Request a payout</h3>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="block text-sm text-gray-600 mb-1">Amount (₹)</label>
              <input
                type="number" min="1" step="0.01" value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`Up to ${rupees(available)}`}
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <p className="text-xs text-gray-400 mt-1">Available: {rupees(available)}</p>
            </div>
            <div>
              <label className="block text-sm text-gray-600 mb-1">Note (optional)</label>
              <input
                value={note} onChange={(e) => setNote(e.target.value)}
                placeholder="Reference for your records"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <button type="submit" disabled={submitting || available <= 0}
              className="w-full py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50 transition-colors">
              {submitting ? 'Requesting…' : 'Request payout'}
            </button>
          </form>
          <div className="mt-4 flex gap-2 text-xs text-gray-500 bg-gray-50 rounded-lg p-3">
            <HiOutlineInformationCircle className="w-4 h-4 flex-shrink-0 text-gray-400 mt-0.5" />
            <p>Payout requests are reviewed and approved by the NClean team. Funds move to your account once settlement and verification are complete.</p>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm overflow-hidden">
          <h3 className="font-semibold text-gray-800 p-5 pb-3">Payout history</h3>
          {withdrawals.length === 0 ? (
            <p className="px-5 pb-6 text-sm text-gray-400">No payout requests yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Requested</th>
                    <th className="text-right px-5 py-3 font-medium">Amount</th>
                    <th className="text-left px-5 py-3 font-medium">Status</th>
                    <th className="text-left px-5 py-3 font-medium">Reference / reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {withdrawals.map((w) => (
                    <tr key={w.id}>
                      <td className="px-5 py-3 text-gray-500 whitespace-nowrap">{formatDateTime(w.createdAt || w.created_at)}</td>
                      <td className="px-5 py-3 text-right font-medium">{rupees(Number(w.amountPaise != null ? w.amountPaise / 100 : w.amount || 0))}</td>
                      <td className="px-5 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${WD_BADGE[w.status] || 'bg-gray-100 text-gray-600'}`}>{wdLabel(w.status)}</span></td>
                      <td className="px-5 py-3 text-gray-500">{w.payoutReference || w.rejectedReason || w.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
