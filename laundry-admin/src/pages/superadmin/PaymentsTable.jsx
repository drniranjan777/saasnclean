const amount = (n, symbol) => `${symbol}${Number(n).toLocaleString(symbol === '₹' ? 'en-IN' : 'en-GB', { maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const when = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const STATES = { paid: ['Paid', 'bg-green-100 text-green-700'], failed: ['Failed', 'bg-red-100 text-red-700'], open: ['Not completed', 'bg-amber-100 text-amber-800'] };
const th = 'py-2 pr-4 font-medium text-left';

/** What stores paid us, and what they started and did not pay. `stores`: with the store's name. A store's older server sends no state: all paid. */
export default function PaymentsTable({ payments, stores = false }) {
  if (!payments.length) return <p className="text-sm text-gray-500">No payments yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-gray-500 border-b">{stores && <th className={th}>Store</th>}<th className={th}>Date</th><th className={th}>Plan</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Reason / reference</th><th className={th}>Time added</th></tr></thead>
        <tbody>{payments.map((p) => {
          const [label, look] = STATES[p.state || 'paid'];
          return (
            <tr key={`${p.code || ''}${p.id}`} className="border-b last:border-0 align-top">
              {stores && <td className="py-2 pr-4"><span dir="auto">{p.name}</span>{p.code && <span className="block text-xs text-gray-500">{p.code}</span>}</td>}
              <td className="py-2 pr-4 whitespace-nowrap">{when(p.paidAt || p.startedAt)}</td>
              <td className="py-2 pr-4">{p.label}<span className="block text-xs text-gray-500">{p.source === 'manual' ? 'Recorded by you' : 'Razorpay'}</span></td>
              <td className="py-2 pr-4 whitespace-nowrap">{amount(p.amount, p.symbol)}{p.tax > 0 && <span className="block text-xs text-gray-500">incl. {amount(p.tax, p.symbol)} tax</span>}</td>
              <td className="py-2 pr-4 whitespace-nowrap"><span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${look}`}>{label}</span>{p.test && <span className="block mt-1 text-xs text-gray-500">Test mode</span>}</td>
              <td className="py-2 pr-4 min-w-[11rem]">{p.note && <span className="block">{p.note}</span>}{p.reference && <span className="block text-xs text-gray-500 break-all">{p.reference}</span>}{!p.note && !p.reference && '—'}</td>
              <td className="py-2">{p.to ? <><span className="whitespace-nowrap">{day(p.from)} –</span> <span className="whitespace-nowrap">{day(p.to)}</span></> : '—'}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
