import { country, ltr, tServer } from '../i18n';
import { ask } from '../components/AskDialog';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlinePrinter, HiOutlineRefresh, HiOutlineUpload, HiOutlineExclamation } from 'react-icons/hi';
import api from '../api/axios';
import { mediaUrl } from '../api/company';
import { useAuth } from '../hooks/useAuth';
import { useLocations } from '../context/LocationContext';
import { errMsg, label, rupee, PAPER_SIZES, LABEL_SIZES } from '../utils/billing';
import { can } from '../utils/roles';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (base, over) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base?.[k]) ? merge(base[k], v) : v;
  return out;
};
/** What differs from base (a store override keeps only its own changes, so later global changes still apply) */
const diff = (value, base) => {
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isObj(v)) {
      const d = diff(v, base?.[k] || {});
      if (Object.keys(d).length) out[k] = d;
    } else if (JSON.stringify(v) !== JSON.stringify(base?.[k])) out[k] = v;
  }
  return out;
};
const getPath = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);
const setPath = (o, path, v) => {
  const keys = path.split('.');
  const copy = { ...o };
  let cur = copy;
  keys.slice(0, -1).forEach(k => { cur[k] = { ...(cur[k] || {}) }; cur = cur[k]; });
  cur[keys[keys.length - 1]] = v;
  return copy;
};

const MANAGER_KEYS = ['phone', 'email', 'address', 'header', 'footer', 'terms', 'instructions', 'thankYou', 'paperSize', 'copies', 'tag.labelSize', 'tag.offsetXmm', 'tag.offsetYmm'];
const SHOW = [
  ['logo', 'Logo'], ['customerAddress', 'Customer address'], ['customerPhone', 'Customer mobile'], ['orderSource', 'Order source'],
  ['pickupDate', 'Pickup date'], ['deliveryDate', 'Delivery date'], ['garmentDetails', 'Garment details (colour, brand, remarks)'],
  ['itemPictures', 'Item pictures'], ['serviceType', 'Service type'], ['discount', 'Discount line'], ['paymentHistory', 'Payment history'], ['balance', 'Balance due'],
  ['paymentQr', 'Payment QR code'], ['signature', 'Signature'], ['seal', 'Seal / stamp'], ['terms', 'Terms & conditions'], ['thankYou', 'Thank-you note'],
];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Form controls read the form through context (defined outside the page so inputs keep focus while typing)
const Ctx = createContext(null);

function Field({ path, title, type = 'text', placeholder, children, className = '' }) {
  const { val, set, editable, overridden } = useContext(Ctx);
  return (
    <label className={`block text-xs text-gray-500 ${className}`}>
      <span className="flex items-center gap-1">{title}{overridden(path) && <span className="text-[10px] px-1 rounded bg-blue-100 text-blue-700">store</span>}</span>
      {children || (type === 'textarea'
        ? <textarea rows={2} disabled={!editable(path)} value={val(path) ?? ''} onChange={(e) => set(path, e.target.value)} placeholder={placeholder} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50" />
        : <input type={type} disabled={!editable(path)} value={val(path) ?? ''} onChange={(e) => set(path, type === 'number' ? Number(e.target.value) : e.target.value)} placeholder={placeholder} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50" />)}
    </label>
  );
}

function Select({ path, title, options }) {
  const { val, set, editable } = useContext(Ctx);
  return (
    <Field path={path} title={title}>
      <select disabled={!editable(path)} value={val(path)} onChange={(e) => set(path, /^\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50">
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
}

function Toggle({ path, title }) {
  const { val, set, editable, overridden } = useContext(Ctx);
  return (
    <label className={`flex items-center gap-2 text-sm py-1 ${editable(path) ? 'cursor-pointer' : 'opacity-60'}`}>
      <input type="checkbox" disabled={!editable(path)} checked={!!val(path)} onChange={(e) => set(path, e.target.checked)} className="w-4 h-4 rounded" />
      <span>{title}</span>{overridden(path) && <span className="text-[10px] px-1 rounded bg-blue-100 text-blue-700">store</span>}
    </label>
  );
}

function Section({ title, children, note }) {
  return (
    <section className="bg-white rounded-xl shadow-sm p-5">
      <h3 className="font-semibold text-gray-700">{title}</h3>
      {note && <p className="text-xs text-gray-400 mb-3">{note}</p>}
      <div className={note ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

export default function InvoiceSettingsPage() {
  const { user } = useAuth();
  // isManager: bound to one store (the Branch Manager here; the page is for owner and manager only)
  const { locations, isManager, current } = useLocations();
  // Owner-only extras: generating missing invoices in bulk (and the logo uploads, which managers can't edit anyway)
  const isAdmin = can(user?.role, 'settings');
  const [scope, setScope] = useState(isManager ? (current?.id || 'mine') : 'global');
  const [meta, setMeta] = useState(null); // { defaults, global, override, effective }
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [previewKind, setPreviewKind] = useState('invoice');
  const [previewHtml, setPreviewHtml] = useState('');
  const frame = useRef(null);
  const box = useRef(null);
  const [room, setRoom] = useState(0); // how wide the preview's place is
  const loaded = !!form;
  useEffect(() => {
    if (!box.current) return undefined;
    const watch = new ResizeObserver(([e]) => setRoom(e.contentRect.width));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [loaded]);

  const locationParam = isManager ? undefined : (scope === 'global' ? undefined : scope);
  const load = async () => {
    try {
      const res = await api.get('/admin/invoice-settings', { params: locationParam ? { locationId: locationParam } : {} });
      setMeta(res.data);
      setForm(res.data.effective);
    } catch (err) {
      toast.error(errMsg(err, 'Could not load the settings'));
    }
  };
  useEffect(() => { load(); }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const globalEffective = useMemo(() => (meta ? merge(meta.defaults, meta.global || {}) : null), [meta]);
  const editable = (path) => !isManager || MANAGER_KEYS.includes(path);

  // Live preview (debounced) from the unsaved form
  useEffect(() => {
    if (!form) return undefined;
    const t = setTimeout(async () => {
      try {
        const res = await api.post('/admin/invoice-settings/preview', { kind: previewKind, settings: form, locationId: locationParam });
        setPreviewHtml(res.data.html);
      } catch { /* the form shows errors on save */ }
    }, 450);
    return () => clearTimeout(t);
  }, [form, previewKind, scope]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form || !meta) return <p className="text-gray-400 text-center py-12">Loading…</p>;

  const val = (path) => getPath(form, path);
  const set = (path, v) => setForm(prev => setPath(prev, path, v));
  const overridden = (path) => scope !== 'global' && getPath(meta.override || {}, path) !== undefined;

  const save = async () => {
    setSaving(true);
    try {
      // Global: the whole form. A store (or a manager's own store): only what differs from the global settings.
      const settings = scope === 'global' && !isManager ? form : diff(form, globalEffective);
      const res = await api.put('/admin/invoice-settings', { locationId: locationParam, settings });
      toast.success(res.message);
      await load();
    } catch (err) {
      toast.error(errMsg(err, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };
  const reset = async () => {
    if (!await ask(scope === 'global'
      ? { title: 'Restore the default settings?', text: 'Every global setting goes back to its default. Settings of single stores stay.', action: 'Restore defaults', danger: true }
      : { title: 'Use the global settings?', text: 'This store\'s own invoice settings are removed.', action: 'Use global settings', danger: true })) return;
    try {
      const res = await api.put('/admin/invoice-settings', { locationId: locationParam, reset: true });
      toast.success(res.message);
      load();
    } catch (err) { toast.error(errMsg(err)); }
  };
  const upload = async (kind, file) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast.error('Use an image under 2 MB'); return; }
    const image = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
    try {
      const res = await api.post('/admin/invoice-settings/upload', { kind, image });
      set(`${kind}Url`, res.data.url);
      toast.success('Uploaded. Save to use it.');
    } catch (err) { toast.error(errMsg(err, 'Upload failed')); }
  };
  // A4 and A5 are shown as the whole page, made smaller to fit: in a narrow frame they would fold as on a phone
  const pageWidth = previewKind === 'invoice' && ['a4', 'a5'].includes(form.paperSize) ? 800 : 0;
  const scale = pageWidth && room ? Math.min(1, room / pageWidth) : 1;
  const testPrint = () => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };

  return (
    <Ctx.Provider value={{ val, set, editable, overridden }}>
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Invoice &amp; Printing</h2>
          <p className="text-sm text-gray-500">Applies to new invoices and tags. Issued invoices keep the details they were issued with.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isManager ? (
            <select value={scope} onChange={(e) => setScope(e.target.value)} className="border rounded-lg px-3 py-2 text-sm font-medium" aria-label="Settings for">
              <option value="global">All stores (global)</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.name} (override)</option>)}
            </select>
          ) : <span className="text-sm text-gray-600">{current?.name || 'My store'}: you can change contact details, texts, paper and label size.</span>}
          <button onClick={reset} className="inline-flex items-center gap-1 px-3 py-2 border rounded-lg text-sm"><HiOutlineRefresh className="w-4 h-4" />{scope === 'global' ? 'Restore defaults' : 'Use global settings'}</button>
          <button disabled={saving} onClick={save} className="px-5 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3 space-y-4">
          <Section title="Business details" note="Printed in the invoice header. The store's own address, phone and GSTIN are used when these are blank.">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field path="companyName" title="Company / brand name" />
              <Field path="legalName" title="Legal name" />
              <Field path="gstin" title="GSTIN" placeholder="From the store / GST settings when blank" />
              <Field path="phone" title="Phone" />
              <Field path="email" title="Email" type="email" />
              <Field path="website" title="Website" />
              <Field path="address" title="Address" type="textarea" className="sm:col-span-2" />
            </div>
          </Section>

          <Section title="Logo, signature and seal" note="PNG or JPG under 2 MB.">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {['logo', 'signature', 'seal'].map(kind => (
                <div key={kind} className="border rounded-lg p-3 text-center">
                  <p className="text-xs text-gray-500 mb-2">{label(kind)}</p>
                  {val(`${kind}Url`) ? <img src={mediaUrl(val(`${kind}Url`))} alt={kind} className="h-14 mx-auto object-contain mb-2" /> : <div className="h-14 flex items-center justify-center text-xs text-gray-300 mb-2">None</div>}
                  <div className="flex justify-center gap-2">
                    <label className={`inline-flex items-center gap-1 px-2 py-1 border rounded text-xs ${editable(`${kind}Url`) ? 'cursor-pointer' : 'opacity-50'}`}>
                      <HiOutlineUpload className="w-3.5 h-3.5" />Upload
                      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!editable(`${kind}Url`)} className="hidden" onChange={(e) => upload(kind, e.target.files?.[0])} />
                    </label>
                    {val(`${kind}Url`) && editable(`${kind}Url`) && <button onClick={() => set(`${kind}Url`, '')} className="px-2 py-1 border rounded text-xs text-red-600">Remove</button>}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Payment QR code" note="Your own QR code from Google Pay, PhonePe, Paytm or your bank. Customers scan it on the invoice and pay you directly. It is printed while something is left to pay.">
            <div className="flex flex-wrap items-start gap-4">
              <div className="border rounded-lg p-3 text-center w-44">
                {val('paymentQrUrl') ? <img src={mediaUrl(val('paymentQrUrl'))} alt="Payment QR code" className="h-32 mx-auto object-contain mb-2" /> : <div className="h-32 flex items-center justify-center text-xs text-gray-400 mb-2">No QR code yet</div>}
                <div className="flex justify-center gap-2">
                  <label className={`inline-flex items-center gap-1 px-2 py-1 border rounded text-xs ${editable('paymentQrUrl') ? 'cursor-pointer' : 'opacity-50'}`}>
                    <HiOutlineUpload className="w-3.5 h-3.5" />Upload
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!editable('paymentQrUrl')} className="hidden" onChange={(e) => { upload('paymentQr', e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {val('paymentQrUrl') && editable('paymentQrUrl') && <button onClick={() => set('paymentQrUrl', '')} className="px-2 py-1 border rounded text-xs text-red-600">Remove</button>}
                </div>
              </div>
              <div className="flex-1 min-w-[14rem] space-y-3">
                <Field path="paymentId" title={country.code === 'IN' ? 'UPI ID (printed under the code)' : 'Payment ID or phone (printed under the code)'} placeholder={country.code === 'IN' ? /* i18n-ignore */ 'yourshop@bank' : ''} />
                <p className="text-xs text-gray-500">Use a square picture of only the code, cut close to its edges, at least 500 × 500 pixels. After saving, scan the preview with your own phone and check the name it shows.</p>
              </div>
            </div>
          </Section>

          <Section title="Invoice format">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field path="invoiceTitle" title="Title" />
              <Select path="paperSize" title="Paper" options={PAPER_SIZES} />
              {val('language') && <Select path="language" title="Invoice language" options={[{ value: 'ar', label: 'Arabic' }, { value: 'en', label: 'English' }]} />}
              <Select path="template" title="Template (A4 / A5)" options={[{ value: 'standard', label: 'Standard' }, { value: 'compact', label: 'Compact' }]} />
              <Select path="dateFormat" title="Date format" options={['DD MMM YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'].map(v => ({ value: v, label: v }))} />
              <Select path="financialYearStartMonth" title="Financial year starts" options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} />
              <Field path="copies" title="Copies" type="number" />
              <Field path="fontSize" title="Font size (px)" type="number" />
              <Field path="marginMm" title="Margin (mm)" type="number" />
              <div className="flex items-end"><Toggle path="roundOff" title="Round new bills to the rupee" /></div>
            </div>
          </Section>

          <Section title="Texts">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field path="header" title="Header note" type="textarea" />
              <Field path="footer" title="Footer" type="textarea" />
              <Field path="terms" title="Terms & conditions" type="textarea" className="sm:col-span-2" />
              <Field path="instructions" title="Care / collection instructions" type="textarea" />
              <Field path="thankYou" title="Thank-you message" type="textarea" />
            </div>
          </Section>

          <Section title="Show on the invoice" note="Invoice number and date, GSTIN (when GST applies), taxes and totals are always printed.">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              {SHOW.map(([k, t]) => <Toggle key={k} path={`show.${k}`} title={t} />)}
            </div>
          </Section>

          <Section title="Garment tags" note="Tag number format must include {ORDER} and {SEQ}; {BRAND} and {BRANCH} are optional. Changing it affects new garments only.">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field path="tag.brand" title="Brand code" />
              <Field path="tag.format" title="Tag number format" className="col-span-2" />
              <Select path="tag.labelSize" title="Label size" options={LABEL_SIZES} />
              <Field path="tag.offsetXmm" title="Printer offset X (mm)" type="number" />
              <Field path="tag.offsetYmm" title="Printer offset Y (mm)" type="number" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 mt-2">
              <Toggle path="tag.showDeliveryDate" title="Delivery date" />
              <Toggle path="tag.showCustomerRef" title="Customer reference" />
              <Toggle path="tag.showRemarks" title="Remarks" />
            </div>
          </Section>

          <Section title="Branch receiving">
            <Toggle path="receiving.requireDiscrepancyApproval" title="A manager or admin must approve count differences before billing" />
          </Section>

          <MissingInvoices isAdmin={isAdmin} />
        </div>

        <div className="xl:col-span-2">
          <div className="bg-white rounded-xl shadow-sm p-3 xl:sticky xl:top-0">
            <div className="flex items-center gap-2 mb-2">
              <div className="inline-flex rounded-lg border overflow-hidden text-sm">
                {['invoice', 'tags'].map(k => <button key={k} onClick={() => setPreviewKind(k)} className={`px-3 py-1.5 ${previewKind === k ? 'bg-secondary text-white' : ''}`}>{k === 'invoice' ? 'Invoice' : 'Tags'}</button>)}
              </div>
              <span className="text-xs text-gray-400 mr-auto">Live preview · sample data</span>
              <button onClick={testPrint} className="inline-flex items-center gap-1 px-3 py-1.5 border rounded-lg text-sm"><HiOutlinePrinter className="w-4 h-4" />Test print</button>
            </div>
            <div ref={box} dir="ltr" className="w-full h-[75vh] border rounded-lg bg-gray-100 overflow-hidden">
            <iframe ref={frame} title="Preview" srcDoc={previewHtml.replace(/src="(\/uploads\/[^"]+)"/g, (_, p) => `src="${mediaUrl(p)}"`)} sandbox="allow-same-origin allow-modals" className="border-0" style={{ width: scale < 1 ? pageWidth : '100%', height: `${100 / scale}%`, transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: '0 0' }} />
            </div>
            <p className="text-[11px] text-gray-400 mt-2">Thermal and label sizes depend on the printer driver. Check alignment with a test print and use the printer offsets if needed.</p>
          </div>
        </div>
      </div>
    </div>
    </Ctx.Provider>
  );
}

/** Orders without an issued invoice (older orders, or ones that failed) and what blocks each */
function MissingInvoices({ isAdmin }) {
  const [data, setData] = useState(null);
  const [running, setRunning] = useState(false);
  const load = () => api.get('/admin/invoices/missing').then(r => setData(r.data)).catch(() => setData({ orders: [], ready: 0 }));
  useEffect(() => { load(); }, []);
  const generate = async (bookingId) => {
    try {
      const res = await api.post(`/admin/bookings/${bookingId}/invoice`);
      toast.success(res.message);
      load();
    } catch (err) { toast.error(errMsg(err)); }
  };
  const backfill = async () => {
    if (!await ask({ title: 'Generate the invoices?', text: `Orders that are ready: ${data.ready}. Each one gets an invoice number.`, action: 'Generate' })) return;
    setRunning(true);
    try {
      const res = await api.post('/admin/invoices/backfill', {});
      toast.success(res.message);
      const failed = res.data.results.filter(r => r.error);
      if (failed.length) toast.error(`${failed.length} failed: ${failed.map(f => `#${f.orderNumber} ${f.error}`).join('; ')}`);
      load();
    } catch (err) { toast.error(errMsg(err)); } finally { setRunning(false); }
  };
  return (
    <section className="bg-white rounded-xl shadow-sm p-5">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <HiOutlineExclamation className="w-5 h-5 text-amber-500" />
        <h3 className="font-semibold text-gray-700 mr-auto">Orders without an invoice</h3>
        {isAdmin && data?.ready > 0 && <button disabled={running} onClick={backfill} className="px-3 py-1.5 bg-secondary text-white rounded-lg text-sm disabled:opacity-50">{running ? 'Generating…' : `Generate ${data.ready} ready`}</button>}
      </div>
      {!data ? <p className="text-sm text-gray-400">Loading…</p> : data.orders.length === 0 ? <p className="text-sm text-green-700">Every order that should have an invoice has one.</p> : (
        <div className="max-h-72 overflow-y-auto divide-y text-sm">
          {data.orders.map(o => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 py-2">
              <Link to={`/billing/${o.id}`} className="font-medium text-secondary">{ltr(`#${o.orderNumber}`)}</Link>
              <span className="text-gray-500">{o.customerName || '—'} · {label(o.orderSource || o.orderType)} · {rupee(o.total)}</span>
              {o.blocker ? <span className="text-xs text-amber-700 ml-auto">{tServer(o.blocker)}</span>
                : <button onClick={() => generate(o.id)} className="ml-auto px-2 py-1 border rounded text-xs">Generate</button>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
