import { useEffect, useState } from 'react';
import { ask } from './AskDialog';
import toast from 'react-hot-toast';
import { HiOutlineClipboardCopy, HiOutlineShieldCheck } from 'react-icons/hi';
import superApi from '../api/superadmin';
import { errMsg, label } from '../utils/billing';
import { smsParts, previewOtpMessage } from '../utils/sms';

/**
 * One provider's settings card (Super Admin; the owner has Razorpay only, on Online payments). Secrets are sent once, stored encrypted on the server and never
 * shown again (only "saved ••••1234"). Live mode can only be switched on after its live test passes, and only once
 * test mode has been verified. Used on Integrations (Razorpay) and OTP & SMS (Twilio, YourBulkSMS).
 */
export const SPEC = {
  razorpay: {
    title: 'Razorpay payments',
    config: [['keyId', 'Key ID', 'rzp_test_…'], ['currency', 'Currency', 'INR']],
    secrets: [['keySecret', 'Key Secret'], ['webhookSecret', 'Webhook Secret']],
  },
  // Our own account for the store's subscription (Super Admin → Store subscription)
  platform_razorpay: {
    title: 'Your Razorpay account (subscription payments)',
    config: [['keyId', 'Key ID', 'rzp_test_…']],
    secrets: [['keySecret', 'Key Secret'], ['webhookSecret', 'Webhook Secret']],
  },
  stripe: { title: 'Stripe payments', config: [], secrets: [['secretKey', 'Secret key (sk_…)']] },
  paypal: { title: 'PayPal payments', config: [['clientId', 'Client ID', '']], secrets: [['clientSecret', 'Secret']] },
  paytabs: { title: 'PayTabs payments', config: [['profileId', 'Profile ID', '12345']], secrets: [['serverKey', 'Server Key']] },
  telr: { title: 'Telr payments', config: [['storeId', 'Store ID', '12345']], secrets: [['authKey', 'Authentication Key'], ['apiKey', 'API Key']] },
  twilio: {
    title: 'Twilio Verify (OTP)',
    config: [
      ['accountSid', 'Account SID', 'AC…'], ['verifyServiceSid', 'Verify Service SID', 'VA…'], ['defaultCountryCode', 'Country code', '+91'],
      ['resendCooldownSeconds', 'Resend cooldown (s)', '60'], ['maxAttempts', 'Max wrong codes', '5'], ['testPhone', 'Test mobile (10 digits)', ''],
    ],
    secrets: [['authToken', 'Auth Token']],
  },
  infobip: {
    title: 'Infobip (OTP by SMS)',
    config: [
      ['baseUrl', 'Account address (API base URL)', 'abc123.api.infobip.com'], ['senderId', 'Sender ID (registered with Infobip)', 'FreshWash'],
      ['testPhone', 'Test mobile', ''], ['messageTemplate', 'Message ({otp} = the code; blank for the usual text)', 'Your verification code is {otp}', true],
    ],
    secrets: [['apiKey', 'API key']],
  },
  bulksms: {
    title: 'YourBulkSMS (OTP by SMS, DLT)',
    config: [
      ['senderId', 'Sender ID (6 letters)', 'NEXONW'], ['dltTemplateId', 'DLT template ID (19 digits)', '19-digit ID from the DLT portal'],
      ['route', 'Route (transactional)', '2'], ['countryCode', 'Country code (digits)', '91'], ['testPhone', 'Test mobile (10 digits)', ''],
      ['messageTemplate', 'Message (DLT-approved text, {#var#} or {#num#} = OTP)', 'Your OTP is {#var#} …', true],
    ],
    secrets: [['authKey', 'Auth key (Authentication Token Key)']],
  },
};

/** Where the owner finds the keys */
export const GATEWAY_HELP = {
  stripe: 'Stripe Dashboard → Developers → API keys → Secret key. Your account needs to accept payments in your currency.',
  paypal: 'developer.paypal.com → Apps & Credentials → your app: Client ID and Secret. The Sandbox app is for Test, the Live app for Live.',
  paytabs: 'PayTabs Dashboard → Developers → Key management: Profile ID and the Server Key.',
  telr: 'Telr Merchant Administration → Integrations: Store ID, the Hosted Payment Page authentication key and the API key. If Telr asks for the server address, allow this server.',
};
const GATEWAYS = ['razorpay', 'platform_razorpay', ...Object.keys(GATEWAY_HELP)];

// Providers whose test sends an OTP to the test number and checks the code
export const OTP_PROVIDERS = ['twilio', 'bulksms', 'infobip'];

/** What an OTP template will send, its length and SMS credits per OTP */
function TemplatePreview({ template }) {
  if (!String(template || '').trim()) return null;
  const { message, problem } = previewOtpMessage(template);
  const { length, unicode, parts, limit } = smsParts(message);
  const costly = parts > 1;
  return (
    <div className={`mt-2 rounded-lg border p-2 text-xs ${problem || costly ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-gray-50'}`}>
      <p className="text-gray-500 mb-1">Preview with code 1234:</p>
      <p className="font-mono text-gray-800 whitespace-pre-wrap break-words">{message}</p>
      <p className={`mt-1 ${problem || costly ? 'text-amber-800' : 'text-gray-500'}`}>
        {problem || `${length} / ${limit} characters${unicode ? ' (Unicode)' : ''} · ${parts} SMS credit${parts === 1 ? '' : 's'} per OTP${costly ? `. Shorten the approved template to ${limit} characters or less for 1 credit.` : ''}`}
      </p>
    </div>
  );
}

/** The webhook address to paste in the Razorpay dashboard, and which keys are in use */
export function RazorpayWebhook({ razorpay }) {
  return (
    <div className="text-sm space-y-1">
      <p className="text-gray-500">Webhook URL (Razorpay Dashboard → Webhooks; events: payment.captured, order.paid, payment.failed, refund.processed):</p>
      <div className="flex gap-2">
        <code className="flex-1 bg-gray-50 border rounded px-2 py-1 text-xs break-all">{razorpay.webhookUrl}</code>
        <button onClick={() => { navigator.clipboard?.writeText(razorpay.webhookUrl); toast.success('Copied'); }} className="px-2 border rounded" title="Copy"><HiOutlineClipboardCopy className="w-4 h-4" /></button>
      </div>
      <p className="text-xs text-gray-400">Keys in use now: {String(razorpay.activeSource || '').startsWith('admin:') ? `these settings (${razorpay.activeSource.slice(6)})` : razorpay.activeSource === 'env' ? 'server .env (fallback)' : 'none'}</p>
    </div>
  );
}

/** client and path: the panel's API client and the provider's address there (default: the Super Admin's) */
export default function IntegrationCard({ provider, view, onSaved, extra, phone, client: api = superApi, path = `/integrations/${provider}` }) {
  const spec = SPEC[provider];
  const [env, setEnv] = useState(view.environment || 'test');
  const [config, setConfig] = useState({});
  const [secrets, setSecrets] = useState({});
  const [enabled, setEnabled] = useState(view.enabled);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(''); // the typed secret that is readable; a saved one never is

  useEffect(() => {
    setConfig(Object.fromEntries(['test', 'live'].map(e => [e, { ...(view.environments[e]?.config || {}) }])));
    setSecrets({ test: {}, live: {} });
    setShown('');
    setEnabled(view.enabled);
  }, [view]);

  const save = async () => {
    setBusy(true);
    try {
      const environments = Object.fromEntries(['test', 'live'].map(e => [e, { config: config[e] || {}, secrets: Object.fromEntries(Object.entries(secrets[e] || {}).filter(([, v]) => v)) }]));
      const res = await api.put(path, { enabled, environment: view.environment, environments });
      toast.success(res.message);
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const clearSecret = async (key) => {
    if (!await ask({ title: `Remove the saved ${key} for ${env}?`, text: 'You will have to enter it again to use it.', action: 'Remove', danger: 'delete' })) return;
    try {
      await api.put(path, { environments: { [env]: { secrets: { [key]: null } } } });
      toast.success('Removed');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); }
  };
  const test = async (body = {}) => {
    setBusy(true);
    try {
      const res = await api.post(`${path}/test`, { environment: env, ...body });
      toast.success(res.message, { duration: 8000 });
      if (body.action === 'check') setCode(''); // a verified code is used up
      onSaved();
    } catch (err) { toast.error(errMsg(err), { duration: 8000 }); } finally { setBusy(false); }
  };
  const switchEnv = async (target) => {
    if (target === 'live') {
      if (!view.verified?.test && !GATEWAY_HELP[provider]) { toast.error('Verify test mode first (Save, then test it on the Test tab).'); return; }
      if (!await ask({ title: 'Switch to live mode?', text: 'Real payments and real OTP messages will be used. The live connection is tested first, and live mode is switched on only if it passes.', action: 'Switch to live' })) return;
      return test(OTP_PROVIDERS.includes(provider) ? { environment: 'live', action: code ? 'check' : 'connection', code: code || undefined, enable: true } : { environment: 'live', enable: true });
    }
    setBusy(true);
    try {
      const res = await api.put(path, { environment: 'test' });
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
        {spec.config.map(([k, t, hint, wide]) => [k, t, k === 'defaultCountryCode' && phone ? `+${phone.dial}` : hint, wide]).map(([k, t, ph, wide]) => (
          <label key={k} className={`block text-xs text-gray-500 ${wide ? 'sm:col-span-2' : ''}`}>{k === 'testPhone' && phone?.example ? `Test mobile (like ${phone.example})` : t}
            {wide
              ? <textarea rows={3} value={config[env]?.[k] ?? ''} placeholder={ph} onChange={(e) => setConfig(c => ({ ...c, [env]: { ...(c[env] || {}), [k]: e.target.value } }))} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-mono text-gray-800" />
              : <input value={config[env]?.[k] ?? ''} placeholder={ph} onChange={(e) => setConfig(c => ({ ...c, [env]: { ...(c[env] || {}), [k]: e.target.value } }))} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-mono text-gray-800" autoComplete="off" />}
            {['bulksms', 'infobip'].includes(provider) && k === 'messageTemplate' && <TemplatePreview template={config[env]?.[k]} />}
          </label>
        ))}
        {spec.secrets.map(([k, t]) => (
          <label key={k} className="block text-xs text-gray-500">{t} {secrets[env]?.[k] ? <span className="text-amber-700">· not saved yet: press Save</span> : ev?.secrets[k]?.set ? <span className="text-green-700">· saved {ev.secrets[k].masked}</span> : <span className="text-amber-700">· not set</span>}
            <div className="flex gap-2 mt-1">
              <input type={shown === env + k ? 'text' : 'password'} value={secrets[env]?.[k] || ''} placeholder={ev?.secrets[k]?.set ? 'Leave blank to keep the saved value' : 'Paste the value'} onChange={(e) => setSecrets(s => ({ ...s, [env]: { ...(s[env] || {}), [k]: e.target.value } }))} className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-sm font-mono" autoComplete="new-password" />
              {secrets[env]?.[k] && <button type="button" onClick={() => setShown(s => (s === env + k ? '' : env + k))} className="px-2 border rounded-lg text-xs">{shown === env + k ? 'Hide' : 'Show'}</button>}
              {ev?.secrets[k]?.set && <button type="button" onClick={() => clearSecret(k)} className="px-2 border rounded-lg text-xs text-red-600">Remove</button>}
            </div>
          </label>
        ))}
      </div>

      {extra && <div className="mt-4">{typeof extra === 'function' ? extra({ env, busy, setBusy }) : extra}</div>}

      <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t">
        <button disabled={busy} onClick={save} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Save</button>
        {GATEWAYS.includes(provider) && <button disabled={busy} onClick={() => test()} className="px-4 py-2 border rounded-lg text-sm inline-flex items-center gap-1"><HiOutlineShieldCheck className="w-4 h-4" />Test {env} connection</button>}
        {OTP_PROVIDERS.includes(provider) && (
          <>
            <button disabled={busy} onClick={() => test({ action: 'connection' })} className="px-3 py-2 border rounded-lg text-sm">{provider === 'bulksms' ? `Check ${env} key & balance` : `Check ${env} account`}</button>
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
