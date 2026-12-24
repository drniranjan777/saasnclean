import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../api/axios';
import { errMsg } from '../utils/billing';
import IntegrationCard, { GATEWAY_HELP, RazorpayWebhook } from '../components/IntegrationCard';

/** Settings → Online payments (owner): the business's own account with a gateway of its country, so its customers' payments go straight to it */
export default function PaymentGatewayPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  const load = () => api.get('/admin/payment-gateway').then(r => { setData(r.data); setError(''); }).catch((err) => { setError(errMsg(err)); toast.error(errMsg(err)); });
  useEffect(() => { load(); }, []);
  if (!data) {
    return error
      ? <div className="text-center py-12 text-gray-500"><p>{error}</p><button onClick={load} className="mt-3 px-4 py-2 border rounded-lg text-sm">Try again</button></div>
      : <p className="text-gray-400 text-center py-12">Loading…</p>;
  }
  // A server from before the other gateways sends only Razorpay
  const gateways = data.gateways || [{ ...data.razorpay, label: 'Razorpay' }];
  const inUse = gateways.find((g) => g.inUse);
  const shown = gateways.find((g) => g.provider === open) || inUse || gateways[0];
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">Online payments</h2>
        <p className="text-sm text-gray-500">Connect your own account to take online payments in your customer app. The money goes straight to your account. Your keys are kept encrypted and are never shown again.</p>
      </div>
      {!data.encryptionKeySet && (
        <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900">Saving keys may not work until support finishes setting up your server.</p>
      )}
      {gateways.length > 1 && (
        <div>
          <p className="text-sm text-gray-600 mb-2">These payment gateways work in your country. One is used at a time: switching one on switches the others off.</p>
          <div role="tablist" className="flex flex-wrap gap-2">
            {gateways.map((g) => (
              <button key={g.provider} type="button" role="tab" aria-selected={g.provider === shown.provider} onClick={() => setOpen(g.provider)}
                className={`px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center gap-2 ${g.provider === shown.provider ? 'border-primary bg-primary/5 text-secondary' : 'bg-white text-gray-600'}`}>
                <bdi>{g.label}</bdi>{g.inUse && <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-semibold">In use</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <IntegrationCard key={shown.provider} provider={shown.provider} client={api} path={shown.provider === 'razorpay' && !data.gateways ? '/admin/payment-gateway' : `/admin/payment-gateway/${shown.provider}`} view={shown} onSaved={load}
        extra={shown.provider === 'razorpay' ? <RazorpayWebhook razorpay={shown} /> : <p className="text-sm text-gray-500">{GATEWAY_HELP[shown.provider]}</p>} />
    </div>
  );
}
