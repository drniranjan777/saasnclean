import { useState } from 'react';
import { ask } from '../../components/AskDialog';

/**
 * What we give a store: its time and how many stores it may have. The same on Store subscription (one store) and on
 * Website → Stores (all of them). Super Admin only.
 */
const input = 'mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800 bg-white';
const dark = 'px-4 py-2 rounded-lg text-sm font-medium bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-50';
export const lastDay = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const monthsText = (n) => `${n} month${n === 1 ? '' : 's'}`;
export const storesText = (s) => (s.allowed === null ? `${s.used} open, no limit` : `${s.used} of ${s.allowed} open`);

/** The last day after `n` more months: from the last day while it still runs, else from today (as the server counts) */
const after = (endsOn, locked, n) => {
  const from = endsOn && !locked ? new Date(`${endsOn}T12:00:00Z`) : new Date();
  const last = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + n, Math.min(from.getUTCDate(), last), 12)).toISOString().slice(0, 10);
};

/** `onAdd({ months, amount, note, shownEnd })` → true when it was saved */
export function AddMonths({ account, months, symbol, busy, onAdd }) {
  const [n, setN] = useState(0); const [amount, setAmount] = useState(''); const [note, setNote] = useState('');
  const save = async () => {
    const until = lastDay(after(account.endsOn, account.locked, n));
    const start = account.status === 'off' ? '\n\nThis store has no subscription now and never locks. After this it has an end date and locks when it passes.' : '';
    if (!await ask({ title: `Add ${monthsText(n)} for ${symbol}${amount}?`, text: `The store then works until the end of ${until}.${start}`, action: 'Add time' })) return;
    if (await onAdd({ months: n, amount, note, shownEnd: account.endsOn })) { setN(0); setAmount(''); setNote(''); }
  };
  return (
    <div>
      <p className="text-sm font-medium text-gray-700">Add time</p>
      <div role="group" aria-label="Months to add" className="mt-2 flex flex-wrap gap-2">
        {months.map((m) => <button key={m} type="button" aria-pressed={n === m} disabled={busy} onClick={() => setN(n === m ? 0 : m)} className={`px-3 py-2 rounded-lg text-sm font-medium border disabled:opacity-50 ${n === m ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{monthsText(m)}</button>)}
      </div>
      {n > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-500">Amount received ({symbol}), 0 if free<input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={input} /></label>
          <label className="text-xs text-gray-500 flex-1 min-w-[12rem]">Note (optional)<input value={note} maxLength={300} placeholder="e.g. Bank transfer, reference number" onChange={(e) => setNote(e.target.value)} className={input} /></label>
          <button type="button" disabled={busy || amount === ''} onClick={save} className={dark}>Add {monthsText(n)}</button>
          <p className="w-full text-sm text-gray-600">The store will work until the end of <b className="text-gray-800">{lastDay(after(account.endsOn, account.locked, n))}</b>.</p>
        </div>
      )}
    </div>
  );
}

/** `onSave(allowed)`: a number, or null for no limit */
export function StoresAllowed({ stores, busy, onSave }) {
  const [value, setValue] = useState(null); // null: not touched
  const saved = stores.allowed === null ? '' : String(stores.allowed);
  const shown = value ?? saved;
  const next = shown.trim() === '' ? null : Number(shown);
  const save = async () => {
    if (next !== null && next < stores.used && !await ask({ title: `Allow only ${next}?`, text: `${stores.used} stores are open now. None of them closes, but no more can be opened.`, action: 'Save' })) return;
    if (await onSave(next)) setValue(null);
  };
  return (
    <div>
      <p className="text-sm font-medium text-gray-700">Stores allowed</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="text-xs text-gray-500 w-40">Open stores, empty for no limit<input type="number" min="1" max="500" step="1" value={shown} placeholder="No limit" onChange={(e) => setValue(e.target.value)} className={input} /></label>
        <button type="button" disabled={busy || shown === saved || (next !== null && (!Number.isInteger(next) || next < 1))} onClick={save} className={dark}>Save</button>
        <span className="pb-2 text-sm text-gray-600">{storesText(stores)}</span>
      </div>
    </div>
  );
}

const Count = ({ label, n, note }) => <div className="rounded-lg bg-gray-50 px-4 py-3"><p className="text-xs text-gray-500">{label}</p><p className="text-lg font-semibold text-gray-800">{n}</p>{note && <p className="text-xs text-gray-500">{note}</p>}</div>;
const number = (n) => Number(n).toLocaleString('en-IN');

/** Login codes by SMS, and WhatsApp messages opened. `price`: rupees for one SMS, when it is known here. */
export function UsageCounts({ sms, whatsapp, price = null }) {
  const cost = (n) => (price === null ? undefined : `about ₹${(n * price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <Count label="SMS today" n={number(sms.today)} />
      <Count label="SMS this month" n={number(sms.month)} note={cost(sms.month)} />
      <Count label="SMS last month" n={number(sms.lastMonth)} note={cost(sms.lastMonth)} />
      <Count label="WhatsApp opened this month" n={number(whatsapp)} note="From the store’s phone, free" />
    </div>
  );
}
