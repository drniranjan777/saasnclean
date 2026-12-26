import { useEffect, useRef, useState } from 'react';
import { ask } from '../components/AskDialog';
import toast from 'react-hot-toast';
import { HiOutlineExclamation, HiOutlineLockOpen } from 'react-icons/hi';
import api from '../api/superadmin';
import { errMsg } from '../utils/billing';
import IntegrationCard from '../components/IntegrationCard';
import { OTP_SETTINGS_CHANGED, easyCode, randomCode } from '../utils/sms';

/**
 * Super Admin → OTP & SMS: how login codes are delivered now, the static test OTP (a fixed code with no SMS, for
 * test numbers or, for a limited time, every number), the paid-SMS limits, and the YourBulkSMS / Twilio settings.
 * The API behind it is admin-only (branch managers get 403).
 */
const AUTO_OFF_LABEL = { 1: '1 hour', 8: '8 hours', 24: '24 hours', 72: '3 days' };
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const sourceLabel = (source) => (source === 'env' ? 'server .env settings' : String(source || '').startsWith('admin:') ? `the settings below (${source.slice(6) === 'live' ? 'Live' : 'Test'})` : '');

export default function OtpSmsPage() {
  const [integrations, setIntegrations] = useState(null);
  const [otp, setOtp] = useState(null);
  const loadIntegrations = () => api.get('/integrations').then(r => setIntegrations(r.data)).catch(err => toast.error(errMsg(err)));
  const loadOtp = () => api.get('/otp-settings').then(r => setOtp(r.data)).catch(err => toast.error(errMsg(err)));
  const loadAll = () => { loadIntegrations(); loadOtp(); };
  useEffect(() => { loadAll(); }, []);
  // Keep the static OTP state current while the page is open (it can switch itself off)
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') loadOtp(); };
    const timer = setInterval(refresh, 60 * 1000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const otpSaved = (data) => { setOtp(data); window.dispatchEvent(new Event(OTP_SETTINGS_CHANGED)); };

  if (!integrations || !otp) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  // A store: our own server sends its SMS, so only the fixed code for test numbers is set here
  if (otp.delivery.provider === 'nclean') {
    return (
      <div className="max-w-5xl space-y-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Test OTP</h2>
          <p className="text-sm text-gray-500">Login codes for this store’s customer and partner apps are sent by NClean’s own SMS service. There is nothing to set up. Here you can only give test numbers a fixed code, for example for the Play Store review of the store’s app.</p>
        </div>
        <StaticOtpCard data={otp} onSaved={otpSaved} onStale={loadOtp} />
      </div>
    );
  }
  // YourBulkSMS delivers in India only, Infobip elsewhere; NClean's own server has both, for the stores in every country
  const bulk = integrations.smsProviders ? integrations.smsProviders.includes('bulksms') : !integrations.infobip;
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">OTP &amp; SMS</h2>
        <p className="text-sm text-gray-500">Login codes for the customer and partner apps. {otp.stores ? 'What you set here sends the codes of every store, also new ones: the stores have no SMS settings of their own. ' : ''}Only Super Admins can see or change this page; every change is recorded.</p>
      </div>
      {!integrations.encryptionKeySet && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900 flex gap-2">
          <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
          SETTINGS_ENCRYPTION_KEY is not set on the server. Development uses a fallback key; production refuses to save SMS keys until it is set.
        </div>
      )}
      <DeliveryStatus otp={otp} />
      {otp.stores && <StoresSms otp={otp} />}
      <StaticOtpCard data={otp} onSaved={otpSaved} onStale={loadOtp} />
      <SmsLimitsCard data={otp} onSaved={otpSaved} />
      {integrations.infobip && <IntegrationCard provider="infobip" view={integrations.infobip} onSaved={loadAll} phone={bulk ? { ...otp.phone, example: '+971501234567' } : otp.phone} extra={<InfobipHelp data={integrations.infobip} />} />}
      {bulk && <IntegrationCard provider="bulksms" view={integrations.bulksms} onSaved={loadAll} extra={({ env, busy, setBusy }) => (
        <BulkSmsHelp data={integrations.bulksms} env={env} busy={busy} setBusy={setBusy} onSaved={loadAll} />
      )} />}
      <IntegrationCard provider="twilio" view={integrations.twilio} onSaved={loadAll} phone={otp.phone} extra={(
        <p className="text-xs text-gray-500">Twilio Verify sends and checks its own codes. While it is enabled it is used instead of {otp.stores ? 'YourBulkSMS and Infobip, for every country' : bulk ? 'YourBulkSMS' : 'Infobip'}.</p>
      )} />
    </div>
  );
}

/** On our own server: what sends the stores' codes, and how many were sent for each store */
const BY = { twilio: 'Twilio Verify', bulksms: 'YourBulkSMS', infobip: 'Infobip' };
function StoresSms({ otp }) {
  const { providers, stores } = otp;
  return (
    <section className="bg-white rounded-xl shadow-sm p-5 text-sm">
      <h3 className="font-semibold text-gray-800">SMS for your stores</h3>
      <ul className="mt-2 space-y-1">
        {[['Stores in India', providers.IN, 'YourBulkSMS'], ['Stores in other countries', providers.abroad, 'Infobip']].map(([where, by, use]) => (
          <li key={where} className={by ? 'text-gray-700' : 'text-red-700'}><span className="font-medium">{where}:</span> {by ? `sent by ${BY[by]}` : `no codes are sent. Set up ${use} below and switch it on.`}</li>
        ))}
      </ul>
      {stores.length === 0 ? <p className="mt-3 text-gray-500">No SMS sent for a store yet.</p> : (
        <table className="mt-3 w-full max-w-md text-left">
          <thead><tr className="text-xs text-gray-500"><th className="py-1 font-medium">Store</th><th className="py-1 font-medium text-right">Last 24 hours</th><th className="py-1 font-medium text-right">Last 30 days</th></tr></thead>
          <tbody>{stores.map((s) => <tr key={s.code} className="border-t text-gray-700"><td className="py-1.5">{s.code}</td><td className="py-1.5 text-right">{s.day}</td><td className="py-1.5 text-right">{s.month}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

/** Who delivers codes right now */
function DeliveryStatus({ otp }) {
  const { delivery, staticOtp } = otp;
  const text = {
    twilio: 'Twilio Verify',
    bulksms: `YourBulkSMS, using ${sourceLabel(delivery.source)}`,
    infobip: 'Infobip, using the settings below',
    console: 'No SMS: this development server writes codes to its log',
    none: `Nobody: no SMS provider is set up, so OTP logins fail. Set up ${otp.phone?.example ? 'Infobip' : 'YourBulkSMS'} below.`,
  }[delivery.provider];
  return (
    <section className={`rounded-xl p-4 text-sm border ${delivery.provider === 'none' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-white border-gray-100 shadow-sm text-gray-700'}`}>
      <p><span className="font-semibold">{otp.stores ? 'Codes of the NClean store itself are sent by:' : 'OTP codes are sent by:'}</span> {text}</p>
      {staticOtp.active && (
        <p className={`mt-1 ${staticOtp.scope === 'all' ? 'text-red-700 font-medium' : 'text-amber-800'}`}>
          Except: static OTP {staticOtp.code} is ON for {staticOtp.scope === 'all' ? 'every number' : `${staticOtp.phones.length} test number${staticOtp.phones.length === 1 ? '' : 's'}`}
          {staticOtp.expiresAt ? ` until ${when(staticOtp.expiresAt)}` : ''}: no SMS goes to {staticOtp.scope === 'all' ? 'anyone' : 'those numbers'}.
        </p>
      )}
    </section>
  );
}

function StaticOtpCard({ data, onSaved, onStale }) {
  const s = data.staticOtp;
  const otpPhone = data.phone || {}; // the country's numbers; India's have no example
  const [on, setOn] = useState(false);
  const [code, setCode] = useState('1234');
  const [scope, setScope] = useState('listed');
  const [phones, setPhones] = useState('');
  const [hours, setHours] = useState('');
  const [busy, setBusy] = useState(false);
  const swapped = useRef(null); // code / auto-off changed for us when "Every number" was picked

  const phonesKey = (s.phones || []).join(',');
  useEffect(() => {
    swapped.current = null;
    setOn(s.active);
    // After it switched itself off because of wrong codes, don't offer the code that was being guessed
    setCode(!s.enabled && s.offReason === 'wrong_codes' ? randomCode() : (s.code || '1234'));
    setScope(s.scope || 'listed');
    setPhones((s.phones || []).join('\n'));
    setHours(s.autoOffHours ? String(s.autoOffHours) : (s.scope === 'all' ? '8' : ''));
  }, [s.active, s.enabled, s.code, s.scope, phonesKey, s.autoOffHours, s.expiresAt, s.offReason]);

  const put = async (staticOtp, extra = {}) => {
    setBusy(true);
    try {
      const res = await api.put('/otp-settings', { staticOtp, ...extra });
      toast.success(res.message, { duration: 7000 });
      onSaved(res.data);
    } catch (err) {
      toast.error(errMsg(err), { duration: 7000 });
      onStale(); // e.g. changed meanwhile (409): show the current settings (the form only resets if they changed)
    } finally { setBusy(false); }
  };
  const save = async () => {
    if (on && scope === 'all') {
      if (!hours) { toast.error('Choose when it switches itself off'); return; }
      if (easyCode(code)) { toast.error(`${code} is too easy to guess for every number. Click "Random code".`); return; }
      if (!await ask({ title: 'Turn on one code for every number?', text: `Every number will accept ${code} for the next ${AUTO_OFF_LABEL[hours]}, and no OTP SMS is sent.\n\nAnyone who knows the code can sign in to any customer or partner account.`, action: 'Turn on', danger: true })) return;
    }
    // The number list only matters for "Only these test numbers" (it is kept as saved otherwise)
    put({ enabled: on, code, scope, ...(scope === 'listed' ? { phones } : {}), autoOffHours: hours || null }, { updatedAt: data.updatedAt });
  };
  const chooseScope = (value) => {
    if (value === scope) return;
    setScope(value);
    if (value === 'all') {
      // The code is all that protects every account, and it must switch itself off
      const next = { code: easyCode(code) ? randomCode() : code, hours: hours || '8' };
      swapped.current = { before: { code, hours }, after: next };
      setCode(next.code);
      setHours(next.hours);
    } else if (swapped.current) {
      // Back to test numbers: undo what picking "Every number" changed, unless it was edited since
      const { before, after } = swapped.current;
      if (code === after.code) setCode(before.code);
      if (hours === after.hours) setHours(before.hours);
      swapped.current = null;
    }
  };

  const expired = s.enabled && !s.active;
  const guessed = !s.enabled && s.offReason === 'wrong_codes';
  return (
    <section className={`bg-white rounded-xl shadow-sm p-5 border-2 ${s.active ? (s.scope === 'all' ? 'border-red-300' : 'border-amber-300') : 'border-transparent'}`}>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h3 className="font-semibold text-gray-800 mr-auto inline-flex items-center gap-2"><HiOutlineLockOpen className="w-5 h-5" />Static test OTP</h3>
        <span className={`text-xs px-2 py-1 rounded-full ${s.active ? (s.scope === 'all' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800') : 'bg-gray-100 text-gray-600'}`}>
          {s.active ? `ON · ${s.scope === 'all' ? 'every number' : `${s.phones.length} test number${s.phones.length === 1 ? '' : 's'}`}${s.expiresAt ? ` · until ${when(s.expiresAt)}` : ''}` : expired || guessed ? 'OFF (switched itself off)' : 'OFF'}
        </span>
        {s.active && <button disabled={busy} onClick={() => put({ enabled: false })} className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm disabled:opacity-50">Turn off now</button>}
      </div>
      <p className="text-xs text-gray-500 mb-4">
        While it is on, the numbers it covers get no SMS: the app asks for the code as usual and accepts this fixed code instead. It works in the customer and the partner app, still expires after 5 minutes and allows 5 tries.
        Switching it off or changing the code stops codes it already issued at once. Every use is logged{data.usage.staticLast24h ? ` (used ${data.usage.staticLast24h} time${data.usage.staticLast24h === 1 ? '' : 's'} in the last 24 hours${data.usage.staticWrong24h ? `, ${data.usage.staticWrong24h} wrong code${data.usage.staticWrong24h === 1 ? '' : 's'}` : ''})` : ''}.
        To stop guessing, it switches itself off after {data.wrongCodeLimit} wrong static codes within a day.
      </p>
      {guessed && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2">
          <HiOutlineExclamation className="w-5 h-5 flex-shrink-0" />
          <span>It switched itself off {when(s.offAt)} after {data.wrongCodeLimit} or more wrong static codes: someone may have been guessing it. Use a different code if you switch it on again.</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="w-4 h-4" />Static OTP on
          </label>
          <div className="text-xs text-gray-500">
            <label htmlFor="static-otp-code">Code (4 digits)</label>
            <div className="mt-1 flex items-center gap-2">
              <input id="static-otp-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" className="w-28 border rounded-lg px-3 py-2 text-sm font-mono tracking-widest" />
              <button type="button" onClick={() => setCode(randomCode())} className="px-2 py-2 border rounded-lg text-xs text-gray-700">Random code</button>
            </div>
            {scope === 'all' && easyCode(code) && <span className="block mt-1 text-red-700">Too easy to guess for every number: use a random code.</span>}
          </div>
          <fieldset className="text-sm space-y-1">
            <legend className="text-xs text-gray-500 mb-1">Works for</legend>
            <label className="flex items-start gap-2"><input type="radio" name="static-scope" checked={scope === 'listed'} onChange={() => chooseScope('listed')} className="mt-1" />
              <span>Only the test numbers listed here <span className="text-gray-400">(recommended, e.g. a Play Store review account)</span></span></label>
            <label className="flex items-start gap-2"><input type="radio" name="static-scope" checked={scope === 'all'} onChange={() => chooseScope('all')} className="mt-1" />
              <span className="text-red-700">Every number: anyone who knows the code can sign in to any account. Switches itself off.</span></label>
          </fieldset>
          <label className="block text-xs text-gray-500">Switch off automatically
            <select value={hours} onChange={(e) => setHours(e.target.value)} className="mt-1 block border rounded-lg px-3 py-2 text-sm">
              <option value="" disabled={scope === 'all'}>Never (until I switch it off)</option>
              {data.autoOffHours.map(h => <option key={h} value={String(h)}>After {AUTO_OFF_LABEL[h] || `${h} hours`}</option>)}
            </select>
            <span className="block mt-1 text-gray-400">Saving while it is on restarts this timer.</span>
          </label>
        </div>
        <label className={`block text-xs ${scope === 'all' ? 'text-gray-300' : 'text-gray-500'}`}>Test numbers ({otpPhone.example ? `like ${otpPhone.example}` : '10 digits'}, one per line; at most {data.maxStaticPhones})
          <textarea rows={7} value={phones} disabled={scope === 'all'} onChange={(e) => setPhones(e.target.value)} placeholder={otpPhone.example ? otpPhone.example.replace(/ /g, '') : '9876543210\n9123456780'} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-mono text-gray-800 disabled:bg-gray-50" />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t">
        <button disabled={busy} onClick={save} className={`px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50 ${on && scope === 'all' ? 'bg-red-600' : 'bg-secondary'}`}>Save</button>
        <span className="text-xs text-gray-400">{data.updatedAt ? `Last changed ${when(data.updatedAt)}${data.updatedBy ? ` by ${data.updatedBy}` : ''}.` : ''}</span>
      </div>
    </section>
  );
}

function SmsLimitsCard({ data, onSaved }) {
  const { limits, usage } = data;
  const [hourly, setHourly] = useState('');
  const [daily, setDaily] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setHourly(limits.hourly ?? '');
    setDaily(limits.daily ?? '');
  }, [limits.hourly, limits.daily]);
  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put('/otp-settings', { limits: { hourly, daily } });
      toast.success(res.message);
      onSaved(res.data);
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const cap = (n) => (n > 0 ? n : 'no limit');
  return (
    <section className="bg-white rounded-xl shadow-sm p-5">
      <h3 className="font-semibold text-gray-800 mb-1">SMS limits</h3>
      <p className="text-xs text-gray-500 mb-3">
        OTP SMS sent through {data.phone?.example ? 'Infobip' : 'YourBulkSMS'}: <span className="font-medium text-gray-700">{usage.smsLastHour}</span> in the last hour (limit {cap(limits.inForce.hourly)}),
        {' '}<span className="font-medium text-gray-700">{usage.smsLast24h}</span> in the last 24 hours (limit {cap(limits.inForce.daily)}).
        At a limit, new OTP requests are refused until the count drops, so scripted sign-ups can't use up the balance. 0 = no limit; blank = the server default.{data.stores ? ' Each store has the same limits for itself.' : ''}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs text-gray-500">Per hour
          <input value={hourly} onChange={(e) => setHourly(e.target.value.replace(/\D/g, ''))} placeholder={`Default ${limits.serverDefault.hourly}`} inputMode="numeric" className="mt-1 block w-36 border rounded-lg px-3 py-2 text-sm" />
        </label>
        <label className="block text-xs text-gray-500">Per day
          <input value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} placeholder={`Default ${limits.serverDefault.daily}`} inputMode="numeric" className="mt-1 block w-36 border rounded-lg px-3 py-2 text-sm" />
        </label>
        <button disabled={busy} onClick={save} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Save limits</button>
      </div>
    </section>
  );
}

/** Infobip help */
function InfobipHelp({ data }) {
  return (
    <div className="text-xs text-gray-500 space-y-2">
      <p>In the Infobip portal: the account address is under API keys (each account has its own), with a key that may send SMS. The networks of most countries, the UAE among them, only deliver from a sender ID registered for your business: ask Infobip to register it first.</p>
      <p>To go live: on each tab save the settings, send a test OTP and verify the code, then click Go live. Up to 160 plain characters is 1 SMS per OTP; Arabic text makes it Unicode (70 characters).</p>
      {data.twilioEnabled && <p className="text-amber-700">Twilio Verify is enabled and takes priority: turn it off to send OTPs through Infobip.</p>}
    </div>
  );
}

/** YourBulkSMS help, the server .env settings in use as a fallback, and copying them into the admin settings */
function BulkSmsHelp({ data, env, busy, setBusy, onSaved }) {
  const e = data.envSettings;
  const target = env === 'live' ? 'Live' : 'Test';
  const copy = async () => {
    const filled = data.environments?.[env]?.secrets?.authKey?.set || data.environments?.[env]?.config?.messageTemplate;
    const liveInUse = env === 'live' && data.environment === 'live' && data.enabled;
    const question = liveInUse
      ? { title: 'Replace the live settings?', text: 'Live is in use. Copying the server .env settings switches live mode off until a live test OTP is verified. OTPs use the server .env settings meanwhile.' }
      : { title: `Replace the ${target} settings?`, text: 'The server .env settings are copied over them.' };
    if ((filled || liveInUse) && !await ask({ ...question, action: 'Replace', danger: true })) return;
    setBusy(true);
    try {
      const res = await api.post('/integrations/bulksms/import-env', { environment: env });
      toast.success(res.message, { duration: 7000 });
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="text-xs text-gray-500 space-y-2">
      {e && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-1">
          <p className="font-medium text-gray-700">Server .env settings (used while these settings are off or incomplete)</p>
          <p>Sender <span className="font-mono">{e.senderId}</span> · DLT template <span className="font-mono">{e.dltTemplateId}</span> · Route <span className="font-mono">{e.route}</span> · Key <span className="font-mono">{e.authKeyMasked}</span></p>
          <p className="font-mono text-gray-700 break-words">{e.messageTemplate}</p>
          <button type="button" disabled={busy} onClick={copy} className="mt-1 px-3 py-1.5 border rounded-lg text-xs text-gray-700 bg-white disabled:opacity-50">Copy into {target} settings</button>
        </div>
      )}
      <p>The message must match the DLT-approved template exactly, character for character, with one variable (<code>{'{#var#}'}</code> or <code>{'{#num#}'}</code>) where the 4-digit OTP goes. Operators drop messages that don't match. Up to 160 plain characters is 1 SMS credit per OTP; ₹, Hindi or curly quotes make it Unicode (70 characters a credit, and the template must be registered as Unicode).</p>
      <p>YourBulkSMS only accepts plain HTTP, so the auth key and each OTP travel unencrypted to the provider. Turn on the panel's IP allow-list if it has one, and change the key if it leaks.</p>
      <p>To go live: on the Live tab, send a test OTP, verify the code, then click Go live. Turning this off falls back to the server .env settings, if they are complete.</p>
      {data.twilioEnabled && <p className="text-amber-700">Twilio Verify is enabled and takes priority: turn it off to send OTPs through YourBulkSMS.</p>}
      <p className="text-gray-400">Used for OTPs now: {sourceLabel(data.activeSource) || 'not configured'}</p>
    </div>
  );
}
