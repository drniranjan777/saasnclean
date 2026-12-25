import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineExclamation } from 'react-icons/hi';
import api from '../api/superadmin';
import { errMsg } from '../utils/billing';
import IntegrationCard, { GATEWAY_HELP, RazorpayWebhook } from '../components/IntegrationCard';

/**
 * Super Admin → Integrations: the payment gateway. OTP providers (Twilio, YourBulkSMS) and the static test OTP
 * are on the OTP & SMS page.
 */
export default function IntegrationsPage() {
  const [data, setData] = useState(null);
  const load = () => api.get('/integrations').then(r => setData(r.data)).catch(err => toast.error(errMsg(err)));
  useEffect(() => { load(); }, []);
  if (!data) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">Integrations</h2>
        <p className="text-sm text-gray-500">The store's payment gateways, for its customers' payments (ours, for the subscription, is on the Store subscription page). The owner can also set it, under Settings → Online payments. Keys are encrypted on the server and never sent to the apps. {data.centralSms ? 'SMS is sent by NClean: there is nothing to set here.' : <>SMS and OTP settings are on the <Link to="/superadmin/otp-sms" className="text-secondary underline">OTP &amp; SMS</Link> page.</>}</p>
      </div>
      {!data.encryptionKeySet && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900 flex gap-2">
          <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
          SETTINGS_ENCRYPTION_KEY is not set on the server. Development uses a fallback key; production refuses to save secrets until it is set.
        </div>
      )}
      {(data.gateways || [data.razorpay]).map((g) => (
        <IntegrationCard key={g.provider} provider={g.provider} view={g} onSaved={load} extra={g.provider === 'razorpay' ? <RazorpayWebhook razorpay={g} /> : <p className="text-sm text-gray-500">{GATEWAY_HELP[g.provider]}</p>} />
      ))}
    </div>
  );
}
