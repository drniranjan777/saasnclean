import { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineRefresh, HiOutlineCash, HiOutlineDownload, HiOutlinePlay } from 'react-icons/hi';
import { platformApi, inr, WITHDRAWAL_STATUS } from '../../api/platform';
import { errMsg } from '../../utils/billing';

const CADENCES = ['', 'daily', 'weekly', 'monthly'];

export default function PlatformFinancePage() {
  const [settings, setSettings] = useState(null);
  const [vendors, setVendors] = useState({});
  const [withdrawals, setWithdrawals] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [cadence, setCadence] = useState('');

  const vName = useCallback((id) => vendors[id] || id?.slice(0, 8), [vendors]);

  const loadWithdrawals = useCallback(() => {
    platformApi.withdrawals(statusFilter ? { status: statusFilter } : {})
      .then(setWithdrawals).catch((e) => toast.error(errMsg(e)));
  }, [statusFilter]);

  useEffect(() => {
    platformApi.financeSettings().then(setSettings).catch(() => {});
    platformApi.listVendors().then((vs) => setVendors(Object.fromEntries(vs.map((v) => [v.id, v.name])))).catch(() => {});
  }, []);
  useEffect(loadWithdrawals, [loadWithdrawals]);

  const run = async (fn, label) => {
    setBusy(true);
    try { const r = await fn(); toast.success(label(r)); loadWithdrawals(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const act = async (fn, label) => { setBusy(true); try { await fn(); toast.success(label); loadWithdrawals(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } };

  const markPaid = (w) => {
    const reference = window.prompt('Payout reference (bank/UTR) — this records a manual payout:');
    if (reference == null) return;
    if (!reference.trim()) { toast.error('A reference is required'); return; }
    act(() => platformApi.markWithdrawalPaid(w.id, reference.trim()), 'Marked paid');
  };
  const reject = (w) => { const r = window.prompt('Reason for rejection:') ; if (r == null) return; act(() => platformApi.rejectWithdrawal(w.id, r), 'Rejected'); };

  return (
    <div className="max-w-6xl">
      <h1 className="text-xl font-semibold text-slate-800">Finance &amp; payouts</h1>
      <p className="text-sm text-gray-500">Oversee vendor balances, approve withdrawals and record payouts.</p>

      {/* Settings + actions */}
      <div className="bg-white rounded-xl shadow-sm p-5 mt-4 flex flex-wrap items-center gap-x-8 gap-y-3">
        <Metric label="Payouts" value={settings ? (settings.payoutsEnabled ? 'Enabled' : 'Gated') : '…'} tone={settings?.payoutsEnabled ? 'text-green-600' : 'text-amber-600'} />
        <Metric label="Min withdrawal" value={settings ? `₹${settings.minWithdrawal}` : '…'} />
        <Metric label="Hold days" value={settings ? settings.holdDays : '…'} />
        <Metric label="Default commission" value={settings ? `${settings.defaultCommissionPercent}%` : '…'} />
        <div className="flex-1" />
        <div className="flex items-center gap-2">
          <button onClick={() => run(platformApi.runSettlement, (r) => `Settled ${r.settled ?? 0}`)} disabled={busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-200 hover:bg-slate-300 text-slate-700 disabled:opacity-50"><HiOutlineRefresh className="w-4 h-4" />Run settlement</button>
          <button onClick={() => run(platformApi.releaseSettlements, (r) => `Released ${r.released ?? 0}`)} disabled={busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-200 hover:bg-slate-300 text-slate-700 disabled:opacity-50"><HiOutlineCash className="w-4 h-4" />Release matured</button>
        </div>
      </div>

      {/* Payout cycle */}
      <div className="bg-white rounded-xl shadow-sm p-5 mt-4 flex flex-wrap items-center gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-700">Scheduled payout cycle</p>
          <p className="text-xs text-gray-500">Opens withdrawal requests for vendors due per their plan cadence. Payout still requires approval + mark-paid.</p>
        </div>
        <div className="flex-1" />
        <select value={cadence} onChange={(e) => setCadence(e.target.value)} className="px-3 py-2 border rounded-lg text-sm">
          {CADENCES.map((c) => <option key={c || 'all'} value={c}>{c ? c[0].toUpperCase() + c.slice(1) : 'All cadences'}</option>)}
        </select>
        <button onClick={() => run(() => platformApi.runPayoutCycle(cadence || null), (r) => `Opened ${r.counts?.opened ?? 0}, skipped ${r.counts?.skipped ?? 0}`)} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-50"><HiOutlinePlay className="w-4 h-4" />Run cycle</button>
      </div>

      {/* Withdrawals queue */}
      <div className="bg-white rounded-xl shadow-sm mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <p className="text-sm font-semibold text-slate-700">Withdrawals</p>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2 py-1 border rounded-lg text-sm">
            <option value="">All statuses</option>
            {['reserved', 'approved', 'paid', 'rejected', 'failed'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {withdrawals.length === 0 ? <p className="px-5 py-6 text-sm text-gray-400">No withdrawals.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-400 border-b"><Th>Vendor</Th><Th>Amount</Th><Th>Status</Th><Th>Reference</Th><Th>Date</Th><Th>Actions</Th></tr></thead>
            <tbody>
              {withdrawals.map((w) => (
                <tr key={w.id} className="border-b last:border-b-0">
                  <Td>{vName(w.vendorId)}</Td>
                  <Td className="font-medium text-slate-800">{inr(w.amountPaise)}</Td>
                  <Td><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium capitalize ${WITHDRAWAL_STATUS[w.status] || 'bg-gray-100 text-gray-500'}`}>{w.status}</span></Td>
                  <Td className="text-gray-500">{w.payoutReference || (w.rejectedReason ? <span className="text-red-500">{w.rejectedReason}</span> : '—')}</Td>
                  <Td className="text-gray-400">{w.created_at ? new Date(w.created_at).toLocaleDateString() : ''}</Td>
                  <Td>
                    <div className="flex gap-1.5">
                      {w.status === 'reserved' && <Mini onClick={() => act(() => platformApi.approveWithdrawal(w.id), 'Approved')} tone="blue">Approve</Mini>}
                      {w.status === 'approved' && <Mini onClick={() => markPaid(w)} tone="green">Mark paid</Mini>}
                      {w.status === 'approved' && <Mini onClick={() => act(() => platformApi.failWithdrawal(w.id, 'Payout failed'), 'Marked failed')} tone="red">Fail</Mini>}
                      {['reserved', 'approved'].includes(w.status) && <Mini onClick={() => reject(w)} tone="gray">Reject</Mini>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <TransactionsPanel vendors={vendors} />
    </div>
  );
}

function TransactionsPanel({ vendors }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [f, setF] = useState({ vendorId: '', entryType: '', from: '', to: '' });
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
    platformApi.transactions({ ...params, limit: 200 })
      .then((d) => { setRows(d.rows || []); setTotal(d.total || 0); })
      .catch((e) => toast.error(errMsg(e))).finally(() => setLoading(false));
  }, [f]);
  useEffect(load, [load]);

  const downloadCsv = () => {
    const header = ['date', 'vendor', 'account', 'type', 'amount', 'note'];
    const lines = [header.join(',')];
    for (const r of rows) {
      const cells = [r.created_at, vendors[r.vendorId] || r.vendorId || '', r.account, r.entryType, r.amount, r.note || ''];
      lines.push(cells.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'transactions.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="bg-white rounded-xl shadow-sm mt-4 overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3 border-b flex-wrap gap-2">
        <p className="text-sm font-semibold text-slate-700">Transactions (ledger) <span className="text-xs font-normal text-gray-400">{total} entries</span></p>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={f.vendorId} onChange={(e) => setF((s) => ({ ...s, vendorId: e.target.value }))} className="px-2 py-1 border rounded-lg text-sm">
            <option value="">All vendors</option>
            {Object.entries(vendors).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <input placeholder="entry type" value={f.entryType} onChange={(e) => setF((s) => ({ ...s, entryType: e.target.value }))} className="px-2 py-1 border rounded-lg text-sm w-28" />
          <input type="date" value={f.from} onChange={(e) => setF((s) => ({ ...s, from: e.target.value }))} className="px-2 py-1 border rounded-lg text-sm" />
          <input type="date" value={f.to} onChange={(e) => setF((s) => ({ ...s, to: e.target.value }))} className="px-2 py-1 border rounded-lg text-sm" />
          <button onClick={downloadCsv} disabled={!rows.length} className="flex items-center gap-1 px-2.5 py-1 border rounded-lg text-sm text-slate-600 hover:bg-gray-50 disabled:opacity-40"><HiOutlineDownload className="w-4 h-4" />CSV</button>
        </div>
      </div>
      {loading ? <p className="px-5 py-6 text-sm text-gray-400">Loading…</p> : rows.length === 0 ? <p className="px-5 py-6 text-sm text-gray-400">No transactions.</p> : (
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white"><tr className="text-left text-xs text-gray-400 border-b"><Th>Date</Th><Th>Vendor</Th><Th>Account</Th><Th>Type</Th><Th>Amount</Th><Th>Note</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-b-0">
                  <Td className="text-gray-400 whitespace-nowrap">{r.created_at ? new Date(r.created_at).toLocaleDateString() : ''}</Td>
                  <Td>{r.vendorId ? (vendors[r.vendorId] || r.vendorId.slice(0, 8)) : <span className="text-gray-300">platform</span>}</Td>
                  <Td className="text-gray-600">{r.account}</Td>
                  <Td className="text-gray-500">{r.entryType}</Td>
                  <Td className={`font-medium ${r.amount < 0 ? 'text-red-600' : 'text-slate-800'}`}>₹{r.amount}</Td>
                  <Td className="text-gray-400 truncate max-w-xs">{r.note}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, tone }) { return <div><p className="text-xs text-gray-400">{label}</p><p className={`text-base font-semibold ${tone || 'text-slate-800'}`}>{value}</p></div>; }
function Th({ children }) { return <th className="px-4 py-2 font-medium">{children}</th>; }
function Td({ children, className = '' }) { return <td className={`px-4 py-2.5 ${className}`}>{children}</td>; }
const MINI = { blue: 'text-blue-600 hover:bg-blue-50', green: 'text-green-600 hover:bg-green-50', red: 'text-red-600 hover:bg-red-50', gray: 'text-gray-500 hover:bg-gray-100' };
function Mini({ onClick, tone, children }) { return <button onClick={onClick} className={`px-2 py-1 rounded text-xs font-medium ${MINI[tone]}`}>{children}</button>; }
