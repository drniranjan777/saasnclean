import { useState } from 'react';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { Fields, withKeys } from './Fields';
import { dark, fail, useUnsaved, useWebsite } from './shared';

const NEEDED = { email: 'Support email', whatsapp: 'WhatsApp number', companyName: 'Company legal name', address: 'Registered address', hosting: 'Country where the data is stored', providers: 'Service providers', keepDays: 'Days an ended trial is kept' };

/** Super Admin → Website → Menus and contact: what every page of the website shares */
export default function SettingsPage() {
  const { schema, settings, setSettings, emailReady } = useWebsite();
  const [form, setForm] = useState(() => withKeys(schema.settings, settings)); const [part, setPart] = useState('contact'); const [dirty, setDirty] = useState(false); const [busy, setBusy] = useState(false);
  useUnsaved(dirty);
  const missing = Object.keys(NEEDED).filter((k) => !form.contact[k]);
  const save = async (e) => { e.preventDefault(); setBusy(true); try { const r = await superApi.put('/website/settings', form); setSettings(r.data); setDirty(false); toast.success(r.message); } catch (err) { fail(err); } finally { setBusy(false); } };
  return (
    <form onSubmit={save} className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-bold text-gray-800">Menus and contact</h2><p className="text-sm text-gray-500">The menu, footer, company details and Google codes, used on every page.</p></div><button type="submit" disabled={busy || !dirty} className={dark}>Save</button></div>
      {(missing.length > 0 || !emailReady) && (
        <section className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-sm text-amber-900">
          <h3 className="font-semibold">Before the website opens</h3>
          {missing.length > 0 && <p className="mt-1">Fill in: {missing.map((k) => NEEDED[k]).join(', ')}. Until then, the sentences that need them are left out of the website and the privacy policy.</p>}
          {!emailReady && <p className="mt-1">Emails can&apos;t be sent yet: set SMTP2GO_API_KEY and SMTP_FROM in the server&apos;s .env. Without them nobody can get the code that opens the demo, and you get no email about a request.</p>}
        </section>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Part">{Object.entries(schema.settings).map(([k, f]) => <button key={k} type="button" aria-pressed={part === k} onClick={() => setPart(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${part === k ? 'bg-slate-800 text-white' : 'bg-white border text-gray-700'}`}>{f.label.replace('Menu and footer: ', '')}</button>)}</div>
      <section className="bg-white rounded-xl shadow-sm p-5"><h3 className="mb-4 font-semibold text-gray-800">{schema.settings[part].label}</h3><Fields key={part} fields={schema.settings[part].fields} value={form[part]} onChange={(v) => { setForm({ ...form, [part]: v }); setDirty(true); }} /></section>
    </form>
  );
}
