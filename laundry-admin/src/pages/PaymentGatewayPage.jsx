import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../api/axios';
import { errMsg } from '../utils/billing';
import IntegrationCard, { RazorpayWebhook } from '../components/IntegrationCard';

/** Settings → Online payments (owner): the business's own Razorpay account, so its customers' payments go straight to it */
export default function PaymentGatewayPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.get('/admin/payment-gateway').then(r => { setData(r.data); setError(''); }).catch((err) => { setError(errMsg(err)); toast.error(errMsg(err)); });
  useEffect(() => { load(); }, []);
  if (!data) {
    return error
      ? <div className="text-center py-12 text-gray-500"><p>{error}</p><button onClick={load} className="mt-3 px-4 py-2 border rounded-lg text-sm">Try again</button></div>
      : <p className="text-gray-400 text-center py-12">Loading…</p>;
  }
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">Online payments</h2>
        <p className="text-sm text-gray-500">Connect your own Razorpay account to take UPI and card payments in your customer app. The money goes straight to your account. Your keys are kept encrypted and are never shown again.</p>
      </div>
      {!data.encryptionKeySet && (
        <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900">Saving keys may not work until support finishes setting up your server.</p>
      )}
      <IntegrationCard provider="razorpay" client={api} path="/admin/payment-gateway" view={data.razorpay} onSaved={load} extra={<RazorpayWebhook razorpay={data.razorpay} />} />
    </div>
  );
}
