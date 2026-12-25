import { useState } from 'react';
import toast from 'react-hot-toast';
import superApi from '../../api/superadmin';
import { errMsg } from '../../utils/billing';

const button = 'px-3 py-2 border rounded-lg text-sm disabled:opacity-50';

/** The address Razorpay reports our subscription payments to: copy it, or change it */
export default function WebhookAddress({ url, usual, onSaved }) {
  const [text, setText] = useState(null); // null: not being changed
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast.success('Copied'); } catch { toast.error('Could not copy. Select the address and copy it.'); }
  };
  const save = async (value) => {
    setBusy(true);
    try {
      const res = await superApi.put('/integrations/platform_razorpay/webhook-address', { url: value });
      toast.success(res.message, { duration: 8000 });
      setText(null);
      onSaved(res.data);
    } catch (err) { toast.error(errMsg(err), { duration: 8000 }); } finally { setBusy(false); }
  };
  return (
    <div>
      <p id="webhook-address">Webhook URL (events: payment.captured, order.paid):</p>
      {text === null ? (
        <div className="mt-1 flex flex-wrap gap-2">
          <code className="flex-1 min-w-[14rem] bg-gray-50 border rounded-lg px-3 py-2 text-xs break-all text-gray-800">{url}</code>
          <button type="button" onClick={copy} className={button}>Copy</button>
          <button type="button" onClick={() => setText(url)} className={button}>Change</button>
        </div>
      ) : (
        <form className="mt-1 space-y-2" onSubmit={(e) => { e.preventDefault(); save(text); }}>
          <input type="url" required autoFocus maxLength={300} aria-labelledby="webhook-address" value={text} onChange={(e) => setText(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm font-mono text-gray-800" />
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || text.trim() === url} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">{busy ? 'Checking…' : 'Save address'}</button>
            <button type="button" disabled={busy} onClick={() => setText(null)} className={button}>Cancel</button>
            {url !== usual && <button type="button" disabled={busy} onClick={() => save('')} className={button}>Use this server’s own address</button>}
          </div>
          <p className="text-xs">The address is saved only if it reaches this server. Then enter the same address in Razorpay (Dashboard → Webhooks), or payments are not reported.</p>
        </form>
      )}
    </div>
  );
}
