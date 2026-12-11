import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineClipboardCopy, HiOutlineShieldCheck, HiOutlineExclamation } from 'react-icons/hi';
import api from '../api/axios';
import { errMsg, label } from '../utils/billing';

/**
 * Super Admin → Integrations. Secrets are sent once, stored encrypted on the server and never shown again
 * (only "set ••••1234"). Live mode can only be switched on after its connection test passes, and only once
 * test mode has been verified.
 */
const SPEC = {
  razorpay: {
    title: 'Razorpay payments',
    config: [['keyId', 'Key ID', 'rzp_test_…'], ['currency', 'Currency', 'INR']],
    secrets: [['keySecret', 'Key Secret'], ['webhookSecret', 'Webhook Secret']],
  },
  twilio: {
    title: 'Twilio Verify (OTP)',
    config: [
      ['accountSid', 'Account SID', 'AC…'], ['verifyServiceSid', 'Verify Service SID', 'VA…'], ['defaultCountryCode', 'Country code', '+91'],
      ['resendCooldownSeconds', 'Resend cooldown (s)', '60'], ['maxAttempts', 'Max wrong codes', '5'], ['testPhone', 'Test mobile (10 digits)', ''],
    ],
    secrets: [['authToken', 'Auth Token']],
  },
  yourbulksms: {
    title: 'YourBulkSMS + DLT (OTP)',
    config: [
      ['sender', 'Sender ID / header (DLT)', 'e.g. NCLEAN'], ['dltTemplateId', 'DLT template ID (DLT_TE_ID)', ''], ['dltEntityId', 'DLT entity / PE ID (optional)', ''],
      ['messageTemplate', 'Message template — must contain {otp}', 'Your NClean OTP is {otp}. Valid for 10 minutes.'],
      ['apiUrl', 'API URL', 'https://sms.yourbulksms.com/api/sendhttp.php'], ['route', 'Route', '4'], ['country', 'Country code', '91'],
      ['resendCooldownSeconds', 'Resend cooldown (s)', '60'], ['maxAttempts', 'Max wrong codes', '5'], ['testPhone', 'Test mobile (10 digits)', ''],
    ],
    secrets: [['authKey', 'Auth key']],
  },
};

export default function IntegrationsPage() {
  const [data, setData] = useState(null);
  const load = () => api.get('/admin/integrations').then(r => setData(r.data)).catch(err => toast.error(errMsg(err)));
  useEffect(() => { load(); }, []);
  if (!data) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">Integrations</h2>
        <p className="text-sm text-gray-500">Payment gateway and OTP provider. Only Super Admins can see this page. Keys are encrypted on the server and never sent to the apps.</p>
      </div>
      {!data.encryptionKeySet && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900 flex gap-2">
          <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
          SETTINGS_ENCRYPTION_KEY is not set on the server. Development uses a fallback key; production refuses to save secrets until it is set.
        </div>
      )}
      <Provider provider="razorpay" view={data.razorpay} onSaved={load} extra={(
        <div className="text-sm space-y-1">
          <p className="text-gray-500">Webhook URL (Razorpay Dashboard → Webhooks; events: payment.captured, order.paid, payment.failed, refund.processed):</p>
          <div className="flex gap-2">
            <code className="flex-1 bg-gray-50 border rounded px-2 py-1 text-xs break-all">{data.razorpay.webhookUrl}</code>
            <button onClick={() => { navigator.clipboard?.writeText(data.razorpay.webhookUrl); toast.success('Copied'); }} className="px-2 border rounded" title="Copy"><HiOutlineClipboardCopy className="w-4 h-4" /></button>
          </div>
          <p className="text-xs text-gray-400">Keys in use now: {String(data.razorpay.activeSource || '').startsWith('admin:') ? `these settings (${data.razorpay.activeSource.slice(6)})` : data.razorpay.activeSource === 'env' ? 'server .env (fallback)' : 'none'}</p>
        </div>
      )} />
      <Provider provider="twilio" view={data.twilio} onSaved={load} />
      {data.yourbulksms && (
        <Provider provider="yourbulksms" view={data.yourbulksms} onSaved={load} extra={(
          <p className="text-xs text-gray-500">
            The code is generated and checked by NClean; YourBulkSMS only delivers it. The sender header, template ID
            and (where required) entity/PE ID come from your DLT registration, and the message template must match the
            approved DLT text exactly apart from the <code className="bg-gray-50 border rounded px-1">{'{otp}'}</code> variable.
            When this is enabled and Twilio is off, OTPs are sent through here.
          </p>
        )} />
      )}
    </div>
  );
}

function Provider({ provider, view, onSaved, extra }) {
  const spec = SPEC[provider];
  const [env, setEnv] = useState(view.environment || 'test');
  const [config, setConfig] = useState({});
  const [secrets, setSecrets] = useState({});
  const [enabled, setEnabled] = useState(view.enabled);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');

  useEffect(() => {
    setConfig(Object.fromEntries(['test', 'live'].map(e => [e, { ...(view.environments[e]?.config || {}) }])));
    setSecrets({ test: {}, live: {} });
    setEnabled(view.enabled);
  }, [view]);

  const save = async () => {
    setBusy(true);
    try {
      const environments = Object.fromEntries(['test', 'live'].map(e => [e, { config: config[e] || {}, secrets: Object.fromEntries(Object.entries(secrets[e] || {}).filter(([, v]) => v)) }]));
      const res = await api.put(`/admin/integrations/${provider}`, { enabled, environment: view.environment, environments });
      toast.success(res.message);
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const clearSecret = async (key) => {
    if (!window.confirm(`Remove the saved ${key} for ${env}?`)) return;
    try {
      await api.put(`/admin/integrations/${provider}`, { environments: { [env]: { secrets: { [key]: null } } } });
      toast.success('Removed');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); }
  };
  const test = async (body = {}) => {
    setBusy(true);
    try {
      const res = await api.post(`/admin/integrations/${provider}/test`, { environment: env, ...body });
      toast.success(res.message, { duration: 6000 });
      onSaved();
    } catch (err) { toast.error(errMsg(err), { duration: 8000 }); } finally { setBusy(false); }
  };
  const switchEnv = async (target) => {
    if (target === 'live') {
      if (!view.verified?.test) { toast.error('Verify test mode first (Save, then Test connection on Test).'); return; }
      if (!window.confirm('Switch to LIVE? Real payments / real OTP messages will be used. The live connection is tested first and live mode is only switched on if it passes.')) return;
      return test((provider === 'twilio' || provider === 'yourbulksms') ? { environment: 'live', action: code ? 'check' : 'connection', code: code || undefined, enable: true } : { environment: 'live', enable: true });
    }
    setBusy(true);
    try {
      const res = await api.put(`/admin/integrations/${provider}`, { environment: 'test' });
      toast.success(res.message);
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
    return null;
  };

  const ev = view.environments[env];
  return (
    <section className="bg-white rounded-xl shadow-sm p-5">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h3 className="font-semibold text-gray-800 mr-auto">{spec.title}</h3>
        <span className={`text-xs px-2 py-1 rounded-full ${view.status === 'verified' ? 'bg-green-100 text-green-700' : view.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{label(view.status)}</span>
        <span className={`text-xs px-2 py-1 rounded-full ${view.environment === 'live' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>In use: {view.environment === 'live' ? 'LIVE' : 'Test'}</span>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Enabled</label>
      </div>
      {view.lastError && <p className="text-sm text-red-600 mb-3">Last test: {view.lastError}</p>}

      <div className="inline-flex rounded-lg border overflow-hidden text-sm mb-4">
        {['test', 'live'].map(e => (
          <button key={e} onClick={() => setEnv(e)} className={`px-4 py-1.5 ${env === e ? (e === 'live' ? 'bg-red-600 text-white' : 'bg-secondary text-white') : ''}`}>
            {e === 'live' ? 'Live keys' : 'Test keys'}{view.verified?.[e] ? ' ✓' : ''}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {spec.config.map(([k, t, ph]) => (
          <label key={k} className="block text-xs text-gray-500">{t}
            <input value={config[env]?.[k] ?? ''} placeholder={ph} onChange={(e) => setConfig(c => ({ ...c, [env]: { ...(c[env] || {}), [k]: e.target.value } }))} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-mono text-gray-800" autoComplete="off" />
          </label>
        ))}
        {spec.secrets.map(([k, t]) => (
          <label key={k} className="block text-xs text-gray-500">{t} {ev?.secrets[k]?.set ? <span className="text-green-700">· saved {ev.secrets[k].masked}</span> : <span className="text-amber-700">· not set</span>}
            <div className="flex gap-2 mt-1">
              <input type="password" value={secrets[env]?.[k] || ''} placeholder={ev?.secrets[k]?.set ? 'Leave blank to keep the saved value' : 'Paste the value'} onChange={(e) => setSecrets(s => ({ ...s, [env]: { ...(s[env] || {}), [k]: e.target.value } }))} className="flex-1 border rounded-lg px-3 py-2 text-sm font-mono" autoComplete="new-password" />
              {ev?.secrets[k]?.set && <button type="button" onClick={() => clearSecret(k)} className="px-2 border rounded-lg text-xs text-red-600">Remove</button>}
            </div>
          </label>
        ))}
      </div>

      {extra && <div className="mt-4">{extra}</div>}

      <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t">
        <button disabled={busy} onClick={save} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Save</button>
        {provider === 'razorpay' && <button disabled={busy} onClick={() => test()} className="px-4 py-2 border rounded-lg text-sm inline-flex items-center gap-1"><HiOutlineShieldCheck className="w-4 h-4" />Test {env} connection</button>}
        {(provider === 'twilio' || provider === 'yourbulksms') && (
          <>
            <button disabled={busy} onClick={() => test({ action: 'connection' })} className="px-3 py-2 border rounded-lg text-sm">{provider === 'yourbulksms' ? `Check ${env} settings` : `Check ${env} account`}</button>
            <button disabled={busy} onClick={() => test({ action: 'send' })} className="px-3 py-2 border rounded-lg text-sm">Send test OTP</button>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="Code" className="w-20 border rounded-lg px-2 py-2 text-sm" />
            <button disabled={busy || !code} onClick={() => test({ action: 'check', code })} className="px-3 py-2 border rounded-lg text-sm">Verify code</button>
          </>
        )}
        <span className="mr-auto" />
        {view.environment === 'live'
          ? <button disabled={busy} onClick={() => switchEnv('test')} className="px-3 py-2 border rounded-lg text-sm">Switch to test mode</button>
          : <button disabled={busy} onClick={() => switchEnv('live')} className="px-3 py-2 border border-red-300 text-red-700 rounded-lg text-sm">Go live…</button>}
      </div>
      <p className="text-xs text-gray-400 mt-2">{view.lastVerifiedAt ? `Last verified ${new Date(view.lastVerifiedAt).toLocaleString('en-IN')}. ` : ''}Changing keys for an environment means testing it again.</p>
    </section>
  );
}
