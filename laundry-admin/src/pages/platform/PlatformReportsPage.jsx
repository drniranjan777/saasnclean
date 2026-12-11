import { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineDownload } from 'react-icons/hi';
import { platformApi, inr } from '../../api/platform';
import { errMsg } from '../../utils/billing';

export default function PlatformReportsPage() {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState(null);
  const [range, setRange] = useState({ from: '', to: '' });
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    const params = {};
    if (range.from) params.from = range.from;
    if (range.to) params.to = range.to;
    platformApi.vendorReport(params)
      .then((d) => { setRows(d.rows || []); setTotals(d.totals || null); })
      .catch((e) => toast.error(errMsg(e))).finally(() => setLoading(false));
  }, [range]);
  useEffect(load, [load]);

  const downloadCsv = () => {
    const header = ['vendor', 'code', 'orders', 'gross', 'discount', 'commission', 'vendor_payable'];
    const lines = [header.join(',')];
    for (const r of rows) {
      const cells = [r.name, r.code, r.orders, r.grossPaise / 100, r.discountPaise / 100, r.commissionPaise / 100, r.vendorPayablePaise / 100];
      lines.push(cells.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'vendor-report.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="max-w-6xl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">Vendor report</h1>
          <p className="text-sm text-gray-500">Revenue, commission and payable per vendor, over a date range.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="text-xs text-gray-500">From <input type="date" value={range.from} onChange={(e) => setRange((s) => ({ ...s, from: e.target.value }))} className="ml-1 px-2 py-1.5 border rounded-lg text-sm" /></label>
          <label className="text-xs text-gray-500">To <input type="date" value={range.to} onChange={(e) => setRange((s) => ({ ...s, to: e.target.value }))} className="ml-1 px-2 py-1.5 border rounded-lg text-sm" /></label>
          <button onClick={downloadCsv} disabled={!rows.length} className="flex items-center gap-1 px-3 py-1.5 border rounded-lg text-sm text-slate-600 hover:bg-gray-50 disabled:opacity-40"><HiOutlineDownload className="w-4 h-4" />CSV</button>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm mt-5 overflow-hidden">
        {loading ? <p className="px-5 py-6 text-sm text-gray-400">Loading…</p> : rows.length === 0 ? <p className="px-5 py-6 text-sm text-gray-400">No settled orders in this range.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-400 border-b">
              <Th>Vendor</Th><Th>Orders</Th><Th>GMV</Th><Th>Discount</Th><Th>Commission</Th><Th>Vendor payable</Th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.vendorId} className="border-b">
                  <Td><span className="font-medium text-slate-800">{r.name}</span> <span className="text-xs text-gray-400">{r.code}</span></Td>
                  <Td className="text-gray-500">{r.orders}</Td>
                  <Td className="text-slate-700">{inr(r.grossPaise)}</Td>
                  <Td className="text-gray-500">{inr(r.discountPaise)}</Td>
                  <Td className="text-green-700">{inr(r.commissionPaise)}</Td>
                  <Td className="text-slate-700">{inr(r.vendorPayablePaise)}</Td>
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot><tr className="bg-slate-50 font-semibold text-slate-800">
                <Td>Total</Td><Td>{totals.orders}</Td><Td>{inr(totals.grossPaise)}</Td><Td>{inr(totals.discountPaise)}</Td><Td className="text-green-700">{inr(totals.commissionPaise)}</Td><Td>{inr(totals.vendorPayablePaise)}</Td>
              </tr></tfoot>
            )}
          </table>
        )}
      </div>
    </div>
  );
}

function Th({ children }) { return <th className="px-4 py-2 font-medium">{children}</th>; }
function Td({ children, className = '' }) { return <td className={`px-4 py-2.5 ${className}`}>{children}</td>; }
