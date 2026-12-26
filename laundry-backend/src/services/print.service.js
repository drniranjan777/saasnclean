const { UTC_OFFSET, OFFSET_MINUTES } = require('../config/store-time');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { barcodeSvg } = require('../utils/code128');
const { TAX, ARABIC, IN_INDIA } = require('../config/store-country');
const { formatPhone } = require('../utils/phone');
const { ARABIC_WORDS, ARABIC_MONTHS } = require('../config/invoice-arabic');

/**
 * Printable invoice and garment-tag pages, rendered on the server so the admin panel, POS, customer app and
 * partner app all print the same thing. Pages open from short-lived signed links (no login cookie needed),
 * and every value is HTML-escaped.
 */
const LINK_AUDIENCE = 'nclean-print';

const signPrintLink = (payload, expiresIn = '30m') => jwt.sign(payload, env.JWT_SECRET, { audience: LINK_AUDIENCE, expiresIn });
/**
 * The invoice link sent to a customer: short enough for a message, and it doesn't expire. It belongs to the order, so
 * after a correction it opens the new invoice. The key can't be worked out from the order number.
 */
const invoiceKey = (bookingId) => crypto.createHmac('sha256', env.JWT_SECRET).update(`customer-invoice:${bookingId}`).digest('hex').slice(0, 24);
const isInvoiceKey = (key, bookingId) => key.length === 24 && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(invoiceKey(bookingId)));

const verifyPrintLink = (token) => jwt.verify(String(token || ''), env.JWT_SECRET, { audience: LINK_AUDIENCE });

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The invoice's own words, in Arabic when it is asked for (a store in an Arabic-speaking country); names stay as saved */
const wordsIn = (lang) => (lang === 'ar' && ARABIC ? (text) => ARABIC_WORDS[text] ?? String(text).replace(/^Thank you for choosing (.+)!$/, 'شكراً لاختياركم \u2068$1\u2069!') : (text) => text);
const isArabic = (t) => t('Paid') !== 'Paid';
/** Phones print as they were typed in India, with the country code elsewhere */
const phoneText = (phone) => (IN_INDIA ? phone : formatPhone(phone));

/** Date in India time in the configured format */
const fmtDate = (value, format = 'DD MMM YYYY', months = MONTHS) => {
  if (!value) return '';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00${UTC_OFFSET}`) : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + OFFSET_MINUTES * 60000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ist.getUTCFullYear();
  if (format === 'DD/MM/YYYY') return `${dd}/${mm}/${yyyy}`;
  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  return `${dd} ${months[ist.getUTCMonth()]} ${yyyy}`;
};

/** "18:00" → "6 PM", "18:30" → "6:30 PM" */
const fmtTime = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`} ${h < 12 ? 'AM' : 'PM'}`;
};

const PAGE_CSS = {
  a4: '@page { size: A4; margin: MARGINmm; } .sheet { max-width: 190mm; }',
  a5: '@page { size: A5; margin: MARGINmm; } .sheet { max-width: 132mm; } body { font-size: calc(var(--fs) - 1px); }',
};

/** Thermal rolls: the paper's width and the part of it the printer can print on, in mm (the same margin on both sides) */
const ROLLS = { '80mm': { paper: 80, text: 72 }, '58mm': { paper: 58, text: 48 } };

/**
 * The page size of a receipt, used only when the printer is set to a big paper (A4, Letter, Save as PDF): the page is
 * then the receipt itself. On a roll the printer's own paper is kept: with a size of our own the browser would centre
 * the receipt on that paper (feeding blank paper first) or shrink a long bill to fit it.
 */
const receiptPage = (roll, heightMm) => `@media print and (min-width: 101mm) { @page { size: ${ROLLS[roll].paper}mm ${heightMm}mm; } }`;

/**
 * A receipt fills the width the printer can print on, whatever the driver calls the paper (80 or 72 mm, 58 or 48 mm).
 * The height is the same on screen and on paper, so the page script can measure it. Text is all black: a thermal
 * printer turns grey and red into faint dots.
 */
const rollCss = (roll) => {
  const { paper, text } = ROLLS[roll];
  const narrow = 'font-size: 11px;'; // 58 mm: about 36 letters to a line
  return `@page { margin: 0; }
${roll === '58mm' ? `body { ${narrow} }` : ''}
.sheet { width: ${paper}mm; padding: 3mm ${(paper - text) / 2}mm; }
.receipt, .receipt .muted, .receipt .kv td:first-child, .receipt .sum tr.due td { color: #000; }
@media print {
  .sheet { width: 100%; max-width: ${text}mm; margin: 0 auto; padding: 3mm 0; }
  .receipt tr, .receipt .keep { break-inside: avoid; }
}
${roll === '80mm' ? `@media print and (max-width: 70mm) { .sheet { max-width: ${ROLLS['58mm'].text}mm; } body { ${narrow} } }` : ''}`;
};

const toolbar = (sizes, current, extra = '', t = (x) => x, other = '') => `
<div class="toolbar no-print">
  <span>${t('Paper:')}</span>
  ${sizes.map(s => `<a class="${s === current ? 'on' : ''}" href="?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(extra)), size: s })}">${esc(s.toUpperCase())}</a>`).join('')}
  <button type="button" data-act="print">${t('Print / Save as PDF')}</button>
  <button type="button" data-act="share">${t('Share')}</button>${other}
</div>`;

/** What a customer sees above their invoice: one button to save it, and sharing. No paper sizes. */
const customerToolbar = (t, other = '') => `
<div class="toolbar no-print">
  <button type="button" class="main" data-act="print">${t('Download invoice (PDF)')}</button>
  <button type="button" data-act="share">${t('Share')}</button>${other}
</div>`;

/**
 * Toolbar actions and optional auto-print (nonce-allowed script; the page CSP blocks all other scripts).
 * roll ('80mm' | '58mm'): also makes the page exactly as long as the receipt (see receiptPage), once its logo is there.
 */
const pageScript = (nonce, autoPrint, roll, t = (x) => x) => (!nonce ? '' : `<script nonce="${esc(nonce)}">
document.querySelectorAll('[data-act]').forEach(function (b) {
  b.addEventListener('click', function () {
    if (b.dataset.act === 'print') return window.print();
    if (navigator.share) return navigator.share({ title: document.title, url: location.href }).catch(function () {});
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () {
      var before = b.dataset.text || (b.dataset.text = b.textContent);
      b.textContent = '${t('Link copied')}';
      setTimeout(function () { b.textContent = before; }, 2500);
    });
  });
});
${roll ? `function fitPage() {
  var tall = 0;
  document.querySelectorAll('.receipt').forEach(function (r) { tall = Math.max(tall, r.getBoundingClientRect().height); });
  var mm = Math.max(${ROLLS[roll].paper + 1}, Math.ceil(tall * 25.4 / 96) + 5);
  document.getElementById('receipt-page').textContent = ${JSON.stringify(receiptPage(roll, 'HEIGHT'))}.replace('HEIGHT', mm);
}
window.addEventListener('load', fitPage);
window.addEventListener('beforeprint', fitPage);` : ''}
${autoPrint ? 'window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });' : ''}
</script>`);

/** Content-Security-Policy for a rendered print page */
const printCsp = (nonce) => `default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors *`;

const BASE_CSS = `
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Roboto, Arial, "Noto Sans Arabic", "Geeza Pro", Tahoma, sans-serif; font-size: var(--fs); color: #111; margin: 0; background: #f3f4f6; }
.sheet { background: #fff; margin: 0 auto; padding: 8mm; position: relative; }
.toolbar { position: sticky; top: 0; display: flex; gap: 6px; align-items: center; justify-content: center; padding: 8px; background: #1F4E5A; color: #fff; font-size: 13px; z-index: 5; flex-wrap: wrap; }
.toolbar a, .toolbar button { color: #fff; border: 1px solid rgba(255,255,255,.5); border-radius: 6px; padding: 4px 10px; background: transparent; text-decoration: none; cursor: pointer; font-size: 13px; }
.toolbar .main { background: #fff; color: #1F4E5A; font-weight: 700; padding: 9px 16px; font-size: 15px; } .toolbar .main ~ * { padding: 9px 14px; font-size: 15px; }
.toolbar a.on { background: #E8A87C; border-color: #E8A87C; color: #111; }
@media print { body { background: #fff; } .no-print { display: none !important; } .sheet { margin: 0; padding: 0; box-shadow: none; } }
table { width: 100%; border-collapse: collapse; }
.muted { color: #555; }
.right { text-align: right; }
.center { text-align: center; }
.b { font-weight: 700; }
.void { position: absolute; top: 35%; left: 0; right: 0; text-align: center; font-size: 64px; color: rgba(220,38,38,.18); transform: rotate(-20deg); font-weight: 800; pointer-events: none; }
`;

const STATE_LABEL = { unpaid: 'Unpaid', partially_paid: 'Partially paid', paid: 'Paid', overpaid: 'Paid (credit due)', refunded: 'Refunded' };

/** Totals rows shared by both layouts: [label, value, className] */
const summaryRows = (inv, show, t) => {
  const rows = [[t('Total garments'), String(inv.totalGarments), '']];
  rows.push([t('Subtotal'), money(inv.subtotal), '']);
  if (show.discount && Number(inv.discount) > 0) rows.push([t('Discount'), `− ${money(inv.discount)}`, '']);
  if (Number(inv.deliveryFee) > 0) rows.push([t('Pickup & delivery'), money(inv.deliveryFee), '']);
  if (Number(inv.taxTotal) > 0) {
    rows.push([`${t('Taxable amount')}${inv.taxMode === 'inclusive' ? ` (${t(`${TAX.name} included`)})` : ''}`, money(inv.taxableAmount), 'muted']);
    if (!TAX.split) rows.push([`${t(TAX.name)} ${Number(inv.gstRate)}%`, money(inv.taxTotal), 'muted']);
    else if (Number(inv.igst) > 0) rows.push([`IGST ${Number(inv.gstRate)}%`, money(inv.igst), 'muted']);
    else {
      rows.push([`CGST ${Number(inv.gstRate) / 2}%`, money(inv.cgst), 'muted']);
      rows.push([`SGST ${Number(inv.gstRate) / 2}%`, money(inv.sgst), 'muted']);
    }
  }
  if (Number(inv.roundOff) !== 0) rows.push([t('Round-off'), money(inv.roundOff), 'muted']);
  rows.push([t('Grand total'), money(inv.total), 'b grand']);
  if (show.balance) {
    rows.push([t('Amount paid'), money(inv.payment?.amountPaid), '']);
    rows.push([t('Balance due'), money(inv.payment?.balanceDue), Number(inv.payment?.balanceDue) > 0 ? 'b due' : '']);
    if (Number(inv.payment?.creditDue) > 0) rows.push([t('Credit due to customer'), money(inv.payment.creditDue), 'b']);
  }
  return rows;
};

/** Both names, the page's own language first: Kandura · كندورة */
const both = (name, nameAr, t) => {
  if (!nameAr || nameAr === name) return esc(name);
  const [first, second] = isArabic(t) ? [nameAr, name] : [name, nameAr];
  return `<bdi>${esc(first)}</bdi> / <bdi>${esc(second)}</bdi>`;
};
const serviceText = (l, t) => (l.serviceAr ? both(l.service, l.serviceAr, t) : esc(t(l.service)));
/** The item's picture, kept on the invoice. Only our own uploads or an https address. */
const linePicture = (l, show, size) => {
  if (!show.itemPictures || typeof l.image !== 'string' || !/^(\/uploads\/[\w./-]+|https:\/\/[^\s"'<>\\]+)$/.test(l.image)) return '';
  const src = l.image.startsWith('/') ? `${(process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '')}${l.image}` : l.image;
  return `<img class="pic" src="${esc(src)}" alt="" style="width:${size}mm;height:${size}mm">`;
};

/** "3", or "2.5 kg" of clothes billed by weight; and the price of one (of 1 kg) */
const lineQty = (l, t) => (l.kg ? `<bdi>${Number(l.kg)} ${t('kg')}</bdi>` : l.quantity);
const lineRate = (l) => (l.kg ? (l.kgRate === null ? '—' : money(l.kgRate)) : money(l.unitPrice));

const lineDesc = (l, show, t) => {
  const bits = [both(l.name, l.nameAr, t)];
  if (show.serviceType && l.service) bits.push(l.serviceAr ? `<div class="muted">${serviceText(l, t)}</div>` : `<span class="muted"> · ${serviceText(l, t)}</span>`);
  let out = bits.join('');
  if (show.garmentDetails && l.description) out += `<div class="muted small">${esc(l.description)}</div>`;
  if (show.garmentDetails && l.tags?.length && l.tags.length <= 6) out += `<div class="muted small mono">${l.tags.map(esc).join(', ')}</div>`;
  const picture = linePicture(l, show, 11);
  return picture ? `<div class="with-pic">${picture}<div>${out}</div></div>` : out;
};

/** A phone number: read left to right in an Arabic invoice too */
const ltr = (text) => (ARABIC ? `<bdi dir="ltr">${esc(text)}</bdi>` : esc(text));

/** Full-page invoice (A4 / A5) */
const pageInvoice = (inv, t) => {
  const m = inv.meta || {};
  const show = m.show || {};
  const s = inv.seller || {};
  const c = inv.customer || {};
  const date = (value, format = m.dateFormat) => fmtDate(value, format, isArabic(t) ? ARABIC_MONTHS : MONTHS);
  const lines = inv.lines || [];
  const payments = inv.payments || [];
  return `
<div class="sheet">
  ${inv.status === 'cancelled' ? `<div class="void">${t('CANCELLED')}</div>` : ''}
  ${m.header ? `<div class="center muted small" style="margin-bottom:4mm">${esc(m.header)}</div>` : ''}
  <table class="head"><tr>
    <td style="width:60%;vertical-align:top">
      ${show.logo && s.logoUrl ? `<img src="${esc(s.logoUrl)}" alt="" style="max-height:18mm;max-width:50mm;margin-bottom:2mm"><br>` : ''}
      <div class="b" style="font-size:1.35em">${esc(s.companyName)}</div>
      ${s.legalName && s.legalName !== s.companyName ? `<div>${esc(s.legalName)}</div>` : ''}
      ${s.branchName ? `<div>${esc(s.branchName)}${s.branchCode ? ` (${esc(s.branchCode)})` : ''}</div>` : ''}
      <div class="muted">${esc(s.address)}</div>
      <div class="muted">${[s.phone && `${t('Ph:')} ${ltr(s.phone)}`, s.email && esc(s.email), s.website && esc(s.website)].filter(Boolean).join(' · ')}</div>
      ${s.gstin ? `<div><span class="b">${t(TAX.id)}:</span> ${esc(s.gstin)}</div>` : ''}
    </td>
    <td style="vertical-align:top" class="right">
      <div class="b" style="font-size:1.5em;letter-spacing:.04em">${esc(t(m.title || 'Tax Invoice').toUpperCase())}</div>
      <table class="kv">
        <tr><td>${t('Invoice no.')}</td><td class="b mono">${esc(inv.invoiceNumber)}${inv.revision > 1 ? ` <span class="muted">(${t('rev')} ${inv.revision})</span>` : ''}</td></tr>
        <tr><td>${t('Invoice date')}</td><td>${date(inv.issuedAt)}</td></tr>
        <tr><td>${t('Order no.')}</td><td class="mono">${esc(m.orderNumber)}</td></tr>
        ${show.orderSource ? `<tr><td>${t('Order source')}</td><td>${esc(t(m.orderSource))}</td></tr>` : ''}
        <tr><td>${t('Payment')}</td><td>${esc(t(STATE_LABEL[inv.payment?.paymentState] || ''))}</td></tr>
      </table>
    </td>
  </tr></table>

  <table class="parties"><tr>
    <td style="width:55%">
      <div class="label">${t('Bill to')}</div>
      <div class="b">${esc(t(c.name))}</div>
      ${show.customerPhone && c.phone ? `<div>${ltr(phoneText(c.phone))}</div>` : ''}
      ${show.customerAddress && c.address ? `<div class="muted">${esc(c.address)}</div>` : ''}
    </td>
    <td>
      ${show.pickupDate && m.pickupDate ? `<div><span class="label">${t('Pickup date')}</span> ${date(m.pickupDate)}</div>` : ''}
      ${show.deliveryDate && m.deliveryDate ? `<div><span class="label">${t('Expected delivery')}</span> ${date(m.deliveryDate)}</div>` : ''}
      ${m.placeOfSupply ? `<div><span class="label">${t('Place of supply')}</span> ${esc(t(m.placeOfSupply))}</div>` : ''}
      ${s.hsnCode && Number(inv.taxTotal) > 0 ? `<div><span class="label">${t('SAC')}</span> ${esc(s.hsnCode)}</div>` : ''}
    </td>
  </tr></table>

  <table class="items">
    <thead><tr><th style="width:8mm">#</th><th>${t('Description')}</th><th class="right" style="width:12mm">${t('Qty')}</th><th class="right" style="width:22mm">${t('Rate')}</th>${show.discount ? `<th class="right" style="width:20mm">${t('Disc.')}</th>` : ''}<th class="right" style="width:26mm">${t('Amount')}</th></tr></thead>
    <tbody>
      ${lines.map(l => `<tr><td>${l.sn}</td><td>${lineDesc(l, show, t)}</td><td class="right nowrap">${lineQty(l, t)}</td><td class="right">${lineRate(l)}</td>${show.discount ? `<td class="right">${Number(l.discount) > 0 ? money(l.discount) : '—'}</td>` : ''}<td class="right">${money(l.lineTotal)}</td></tr>`).join('')}
    </tbody>
  </table>

  <table class="bottom"><tr>
    <td style="width:52%;vertical-align:top">
      ${show.paymentHistory && payments.length ? `
        <div class="label">${t('Payment history')}</div>
        <table class="pay">${payments.map(p => `<tr><td>${date(p.at)}</td><td>${esc(t(p.kind === 'refund' ? 'Refund' : p.method.toUpperCase()))}${p.reference || p.gatewayPaymentId ? ` <span class="muted mono">${esc(p.reference || p.gatewayPaymentId)}</span>` : ''}</td><td class="right">${p.kind === 'refund' ? '− ' : ''}${money(p.amount)}</td></tr>`).join('')}</table>` : ''}
      ${m.paymentMethod ? `<div class="muted small" style="margin-top:2mm">${t('Payment method:')} ${esc(t(m.paymentMethod))}</div>` : ''}
      ${show.barcode ? `<div style="width:55mm;margin-top:4mm">${barcodeSvg(inv.invoiceNumber, { height: '10mm' })}<div class="mono small center">${esc(inv.invoiceNumber)}</div></div>` : ''}
    </td>
    <td style="vertical-align:top">
      <table class="sum">${summaryRows(inv, show, t).map(([k, v, cls]) => `<tr class="${cls}"><td>${esc(k)}</td><td class="right">${esc(v)}</td></tr>`).join('')}</table>
    </td>
  </tr></table>

  ${show.terms && m.terms ? `<div class="terms"><div class="label">${t('Terms &amp; conditions')}</div>${esc(t(m.terms))}</div>` : ''}
  ${m.instructions ? `<div class="terms"><div class="label">${t('Instructions')}</div>${esc(m.instructions)}</div>` : ''}
  <table class="sign"><tr>
    <td>${show.thankYou && m.thankYou ? `<div class="b">${esc(t(m.thankYou))}</div>` : ''}</td>
    <td class="right">
      ${show.seal && s.sealUrl ? `<img src="${esc(s.sealUrl)}" alt="" style="max-height:20mm;margin-right:4mm">` : ''}
      ${show.signature ? `${s.signatureUrl ? `<img src="${esc(s.signatureUrl)}" alt="" style="max-height:15mm"><br>` : '<div style="height:12mm"></div>'}<div class="muted small">${t('Authorised signatory')} · ${esc(s.companyName)}</div>` : ''}
    </td>
  </tr></table>
  ${m.footer ? `<div class="center muted small" style="margin-top:4mm">${esc(m.footer)}</div>` : ''}
  <div class="center muted small" style="margin-top:2mm">${t('This is a computer-generated invoice.')}</div>
</div>`;
};

/** Thermal receipt (80 mm / 58 mm) */
const receiptInvoice = (inv, t) => {
  const m = inv.meta || {};
  const show = m.show || {};
  const s = inv.seller || {};
  const c = inv.customer || {};
  const date = (value, format = m.dateFormat) => fmtDate(value, format, isArabic(t) ? ARABIC_MONTHS : MONTHS);
  return `
<div class="sheet receipt">
  ${inv.status === 'cancelled' ? `<div class="center b">*** ${t('CANCELLED')} ***</div>` : ''}
  ${m.header ? `<div class="center small text">${esc(m.header)}</div>` : ''}
  <div class="center">
    ${show.logo && s.logoUrl ? `<img src="${esc(s.logoUrl)}" alt="" style="max-height:12mm;max-width:40mm"><br>` : ''}
    <div class="b" style="font-size:1.2em">${esc(s.companyName)}</div>
    ${s.branchName ? `<div>${esc(s.branchName)}</div>` : ''}
    <div class="small">${esc(s.address)}</div>
    ${s.phone ? `<div class="small">${t('Ph:')} ${ltr(s.phone)}</div>` : ''}
    ${s.gstin ? `<div class="small">${t(TAX.id)}: ${esc(s.gstin)}</div>` : ''}
    <div class="b" style="margin-top:1mm">${esc(t(m.title || 'Tax Invoice').toUpperCase())}</div>
  </div>
  <div class="rule"></div>
  <table class="kv small">
    <tr><td>${t('Invoice')}</td><td class="right mono">${esc(inv.invoiceNumber)}</td></tr>
    <tr><td>${t('Date')}</td><td class="right">${date(inv.issuedAt)}</td></tr>
    <tr><td>${t('Order')}</td><td class="right mono">${esc(m.orderNumber)}</td></tr>
    ${show.orderSource ? `<tr><td>${t('Source')}</td><td class="right">${esc(t(m.orderSource))}</td></tr>` : ''}
    <tr><td>${t('Customer')}</td><td class="right">${esc(t(c.name))}</td></tr>
    ${show.customerPhone && c.phone ? `<tr><td>${t('Phone')}</td><td class="right">${ltr(phoneText(c.phone))}</td></tr>` : ''}
    ${show.deliveryDate && m.deliveryDate ? `<tr><td>${t('Delivery')}</td><td class="right">${date(m.deliveryDate)}</td></tr>` : ''}
  </table>
  <div class="rule"></div>
  <table class="small lines">
    <tr class="b"><td>${t('Item')}</td><td class="right">${t('Qty')}</td><td class="right">${t('Amt')}</td></tr>
    ${(inv.lines || []).map(l => `<tr><td>${linePicture(l, show, 7)}${both(l.name, l.nameAr, t)}${show.serviceType && l.service ? ` <span class="muted">(${serviceText(l, t)})</span>` : ''}<div class="muted">${l.kg && l.kgRate === null ? '' : `@ ${lineRate(l)}`}${Number(l.discount) > 0 && show.discount ? ` − ${money(l.discount)}` : ''}</div></td><td class="right">${lineQty(l, t)}</td><td class="right">${money(l.lineTotal)}</td></tr>`).join('')}
  </table>
  <div class="rule"></div>
  <table class="small sum">${summaryRows(inv, show, t).map(([k, v, cls]) => `<tr class="${cls}"><td>${esc(k)}</td><td class="right">${esc(v)}</td></tr>`).join('')}</table>
  ${show.paymentHistory && (inv.payments || []).length ? `<div class="rule"></div><table class="small">${inv.payments.map(p => `<tr><td>${date(p.at, 'DD/MM/YYYY')} ${esc(t(p.kind === 'refund' ? 'Refund' : p.method.toUpperCase()))}</td><td class="right">${p.kind === 'refund' ? '− ' : ''}${money(p.amount)}</td></tr>`).join('')}</table>` : ''}
  ${show.barcode ? `<div class="keep" style="margin:2mm auto 0;width:90%">${barcodeSvg(inv.invoiceNumber, { height: '9mm' })}</div>` : ''}
  ${show.terms && m.terms ? `<div class="rule"></div><div class="small text">${esc(t(m.terms))}</div>` : ''}
  ${m.instructions ? `<div class="rule"></div><div class="small text">${esc(m.instructions)}</div>` : ''}
  ${show.thankYou && m.thankYou ? `<div class="center b" style="margin-top:2mm">${esc(t(m.thankYou))}</div>` : ''}
  ${m.footer ? `<div class="center small text">${esc(m.footer)}</div>` : ''}
</div>`;
};

const INVOICE_CSS = `
.nowrap { white-space: nowrap; }
.small { font-size: .82em; } .mono { font-family: Consolas, "Courier New", monospace; }
.label { font-size: .75em; text-transform: uppercase; letter-spacing: .06em; color: #555; font-weight: 600; margin-right: 4px; }
.head td, .parties td { padding: 0; }
.kv td { padding: 1px 0 1px 8px; } .kv td:first-child { color: #555; }
.parties { margin: 5mm 0 4mm; border-top: 2px solid #1F4E5A; border-bottom: 1px solid #ddd; } .parties td { padding: 3mm 0; vertical-align: top; }
.items th { background: #1F4E5A; color: #fff; text-align: left; padding: 2mm; font-size: .85em; }
.items td { padding: 2mm; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
.items tr { page-break-inside: avoid; }
.bottom { margin-top: 4mm; } .sum td { padding: 1.2mm 0; } .sum tr.grand td { border-top: 2px solid #111; font-size: 1.15em; padding-top: 2mm; } .sum tr.due td { color: #b91c1c; }
.pay td { padding: .8mm 0; font-size: .85em; border-bottom: 1px dashed #e5e7eb; }
.terms { margin-top: 5mm; font-size: .8em; color: #333; white-space: pre-line; }
.sign { margin-top: 8mm; } .sign td { vertical-align: bottom; }
.with-pic { display: flex; gap: 2mm; align-items: center; } .pic { object-fit: contain; flex: none; } .receipt .pic { float: inline-start; margin-inline-end: 1.5mm; }
.receipt { font-family: Consolas, "Courier New", "Segoe UI", "Noto Sans Arabic", "Geeza Pro", Tahoma, monospace; } .receipt td { padding: .6mm 0; vertical-align: top; }
.receipt .rule { border-top: 1px dashed #000; margin: 2mm 0; }
.receipt .text { white-space: pre-line; overflow-wrap: anywhere; }
.receipt .kv td:first-child { padding-left: 0; white-space: nowrap; } .receipt .kv td:last-child { overflow-wrap: anywhere; }
.receipt .lines td:first-child { overflow-wrap: anywhere; } .receipt .lines td + td, .receipt .sum td + td { white-space: nowrap; padding-left: 2mm; }
.receipt .sum tr.grand td { border-top: 1px solid #000; font-size: 1.1em; }
`;

// Right to left: amounts keep their own direction, and what was on the right goes to the left
const RTL_CSS = `
[dir=rtl] .right { text-align: left; } [dir=rtl] .items th { text-align: right; } [dir=rtl] .items th.right { text-align: left; }
[dir=rtl] .items td.right, [dir=rtl] .sum td.right, [dir=rtl] .pay td.right, [dir=rtl] .lines td.right, [dir=rtl] .receipt .small td.right { direction: ltr; }
[dir=rtl] .kv td { padding: 1px 8px 1px 0; } [dir=rtl] .label { margin: 0 0 0 4px; letter-spacing: 0; } [dir=rtl] .mono { unicode-bidi: isolate; }
[dir=rtl] .receipt .kv td:first-child { padding-right: 0; } [dir=rtl] .receipt .lines td + td, [dir=rtl] .receipt .sum td + td { padding: .6mm 2mm .6mm 0; }
`;

const SIZES = ['a4', 'a5', '80mm', '58mm'];

/** Complete HTML document for an invoice view (from invoice.service invoiceView) */
const renderInvoiceHtml = (inv, { size, autoPrint = false, query = '', nonce = '', lang = '', customer = false } = {}) => {
  const t = wordsIn(lang);
  const arabic = isArabic(t);
  const m = inv.meta || {};
  const paper = SIZES.includes(size) ? size : (SIZES.includes(m.paperSize) ? m.paperSize : 'a4');
  const roll = ROLLS[paper] ? paper : '';
  const copies = Math.max(1, Math.min(5, Number(m.copies) || 1));
  const body = roll ? receiptInvoice(inv, t) : pageInvoice(inv, t);
  const pages = Array.from({ length: copies }, (_, i) => (i ? `<div style="page-break-before:always"></div>${body}` : body)).join('');
  const other = ARABIC ? `\n  <a href="?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(query)), size: paper, lang: arabic ? 'en' : 'ar' })}">${arabic ? 'English' : 'العربية'}</a>` : '';
  return `<!DOCTYPE html><html lang="${arabic ? 'ar" dir="rtl' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${t('Invoice')} ${esc(inv.invoiceNumber)}</title>
<style>:root { --fs: ${Number(m.fontSize) || 12}px; }${BASE_CSS}${INVOICE_CSS}${arabic ? RTL_CSS : ''}${roll ? rollCss(roll) : PAGE_CSS[paper].replace('MARGIN', Number(m.marginMm ?? 10))}</style>${roll ? `<style id="receipt-page">${receiptPage(roll, 297)}</style>` : ''}</head>
<body>${!nonce ? '' : customer ? customerToolbar(t, other) : toolbar(SIZES, paper, query, t, other)}${pages}${pageScript(nonce, autoPrint, roll, t)}</body></html>`;
};

// ----- Garment tags -----

const LABELS = {
  '40x25': { w: 40, h: 25 },
  '50x25': { w: 50, h: 25 },
  '50x30': { w: 50, h: 30 },
  a4: { w: 63, h: 34, sheet: true },
};

/**
 * Width of a label's small print in mm, from Arial's letter widths (rounded up a little). The server can't measure
 * text, and this only decides whether something optional still fits.
 */
const metaWidth = (text) => {
  let em = 0;
  for (const ch of String(text)) {
    if (/[\s/.,:;·'|!()\-]/.test(ch)) em += 0.33;
    else if (/[MW%@]/.test(ch)) em += 0.95;
    else if (/[A-Z&]/.test(ch)) em += 0.72;
    else if (/[a-z0-9•]/.test(ch)) em += 0.56;
    else em += 1;
  }
  return em * 5.6 * 0.3528; // .meta is 5.6pt
};

/**
 * Width of capitals in Arial Black, as a share of the letter size: Windows prints the garment line (weight 800) in it.
 * Other systems use a narrower font, so this is the most it takes.
 */
const CAPS = { 1: 'W', 0.944: 'M', 0.889: '&', 0.833: 'GHKNOQU', 0.778: 'ABCDRVXY', 0.722: 'EPSTZ', 0.667: 'FJL0123456789', 0.389: 'I()', 0.333: ' -,./' };
const CAP_WIDTH = new Map(Object.entries(CAPS).flatMap(([w, letters]) => [...letters].map(ch => [ch, Number(w)])));
const capsWidth = (text) => [...String(text)].reduce((sum, ch) => sum + (CAP_WIDTH.get(ch) ?? 1), 0);

/**
 * Letter size (pt) of a tag's garment line, "WINDOW CURTAIN - 01 WASH & IRON": 8, or as much smaller as it takes to
 * fit the label, so the service isn't cut off. Not below 6, where it would be hard to read. The service is printed
 * at 3/4 of it, in Arial Bold: letters at most 95% as wide.
 */
const nameSize = (name, service, width) => {
  const mmPerPt = (capsWidth(name) + capsWidth(service) * 0.95 * 0.75) * 0.3528;
  return Math.min(8, Math.max(6, Math.floor((width / mmPerPt) * 10) / 10));
};

/**
 * One tag. tag = { brand, name, index, count, service, tagNumber, orderNumber, branch, orderDate, deliveryDate,
 * deliveryTime?, customerRef, remarks }
 */
const tagHtml = (t, opts) => {
  // 25 mm-high labels have room for one line of dates/remarks only, so remarks join that line there.
  const compact = opts.h < 30;
  const line = (time, html = (v) => v, remarks = html) => [
    t.orderDate ? `In ${html(t.orderDate)}` : '', t.deliveryDate ? `Due ${html(t.deliveryDate)}${time ? ` ${html(time)}` : ''}` : '', t.customerRef ? html(t.customerRef) : '',
    compact && t.remarks ? remarks(t.remarks) : '',
  ].filter(Boolean).join(' · ');
  // The due time goes on only when the whole line still fits: it must not push a remark off a small label
  const width = opts.w - (compact ? 2.8 : 3.2); // without the label's padding
  const withTime = t.deliveryTime && metaWidth(line(t.deliveryTime)) <= width;
  const name = `${String(t.name).toUpperCase()} - ${String(t.index).padStart(2, '0')}`;
  const service = String(t.service || '').toUpperCase();
  const size = nameSize(service ? `${name} ` : name, service, width);
  const dates = line(withTime ? t.deliveryTime : '', esc, (v) => `<span class="rem">${esc(v)}</span>`);
  return `
<div class="tag${compact ? ' compact' : ''}" style="width:${opts.w}mm;height:${opts.h}mm">
  <div class="inner" style="transform:translate(${opts.dx}mm,${opts.dy}mm)">
    <div class="brand">${esc(t.brand)}</div>
    <div class="name"${size < 8 ? ` style="font-size:${size}pt"` : ''}>${esc(name)}${service ? ` <span class="svc">${esc(service)}</span>` : ''}</div>
    <div class="bc">${barcodeSvg(t.tagNumber, { height: opts.h >= 30 ? '9mm' : '6mm' })}</div>
    <div class="tn">${esc(t.tagNumber)}</div>
    <div class="meta">Order ${esc(t.orderNumber)} · ${esc(t.branch)} · ${esc(t.seq)}</div>
    ${dates ? `<div class="meta">${dates}</div>` : ''}
    ${!compact && t.remarks ? `<div class="meta rem">${esc(t.remarks)}</div>` : ''}
  </div>
</div>`;
};

/** HTML document of tags. tags: see tagHtml. settings: effective tag settings */
const renderTagsHtml = (tags, tagSettings = {}, { size, autoPrint = false, query = '', title = 'Garment tags', nonce = '' } = {}) => {
  const key = LABELS[size] ? size : (LABELS[tagSettings.labelSize] ? tagSettings.labelSize : '50x25');
  const L = LABELS[key];
  const opts = { w: L.w, h: L.h, dx: Number(tagSettings.offsetXmm) || 0, dy: Number(tagSettings.offsetYmm) || 0 };
  const page = L.sheet
    ? '@page { size: A4; margin: 8mm; } .tags { display: grid; grid-template-columns: repeat(3, 63mm); gap: 0 2mm; } .tag { page-break-inside: avoid; border: 1px dashed #bbb; }'
    : `@page { size: ${L.w}mm ${L.h}mm; margin: 0; } .tag { page-break-after: always; } .tags { display: block; } @media screen { .tags { display: flex; flex-wrap: wrap; gap: 4mm; justify-content: center; padding: 4mm; } .tag { background: #fff; outline: 1px dashed #bbb; } }`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style>${BASE_CSS}
.tag { overflow: hidden; padding: 1.2mm 1.6mm; font-family: Arial, sans-serif; color: #000; }
.tag .brand { font-weight: 800; font-size: 7pt; text-align: center; letter-spacing: .05em; border-bottom: .3mm solid #000; padding-bottom: .4mm; }
.tag .name { font-weight: 800; font-size: 8pt; text-align: center; margin-top: .6mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tag .svc { font-weight: 600; font-size: .75em; }
.tag .bc { margin: .6mm 0 0; }
.tag .tn { font-family: Consolas, monospace; font-size: 7pt; text-align: center; font-weight: 700; }
.tag .meta { font-size: 5.6pt; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tag .rem { font-style: italic; }
.tag.compact { padding: .8mm 1.4mm; }
.tag.compact .brand { padding-bottom: .2mm; }
.tag.compact .name { margin-top: .3mm; }
.tag.compact .bc { margin-top: .3mm; }
${page}</style></head>
<body>${nonce ? toolbar(Object.keys(LABELS), key, query) : ''}<div class="tags">${tags.map(t => tagHtml(t, opts)).join('')}</div>
${pageScript(nonce, autoPrint)}</body></html>`;
};

/**
 * Tag view models for an order's garments (index = nth garment of that name, e.g. SHIRT - 02). Also used for a
 * counter bill that isn't saved yet (print.controller draftTags), so its tags are the same before and after payment.
 */
const tagModels = ({ garments, booking, location, settings, serviceNames }) => {
  const perName = new Map();
  const counts = new Map();
  for (const g of garments) counts.set(g.name, (counts.get(g.name) || 0) + 1);
  const all = garments.length;
  const phone = String(booking.customerPhone || '').replace(/\D/g, '');
  return garments.map((g, i) => {
    perName.set(g.name, (perName.get(g.name) || 0) + 1);
    return {
      brand: (settings.companyName || process.env.APP_NAME || 'N Clean Laundry').toUpperCase(),
      name: g.name,
      index: perName.get(g.name),
      count: counts.get(g.name),
      seq: `${i + 1}/${all}`, // piece 2 of 3; not the sequence, which has gaps once a garment was taken off
      service: serviceNames.get(g.serviceId) || '',
      tagNumber: g.tagNumber,
      orderNumber: booking.orderNumber,
      branch: location?.code || '',
      orderDate: fmtDate(booking.get ? booking.get('created_at') : booking.created_at, 'DD/MM/YYYY'),
      deliveryDate: settings.tag?.showDeliveryDate && booking.estimatedDeliveryDate ? fmtDate(booking.estimatedDeliveryDate, 'DD/MM/YYYY') : '',
      deliveryTime: settings.tag?.showDeliveryDate && booking.estimatedDeliveryDate ? fmtTime(booking.dueTime) : '',
      customerRef: settings.tag?.showCustomerRef && phone ? `Ref ••${phone.slice(-4)}` : '',
      remarks: [g.kg && `${Number(g.kg)} kg`, settings.tag?.showRemarks && g.remarks].filter(Boolean).join(' · '),
    };
  });
};

module.exports = { invoiceKey, isInvoiceKey, signPrintLink, verifyPrintLink, printCsp, renderInvoiceHtml, renderTagsHtml, tagModels, esc, fmtDate, fmtTime, SIZES, LABELS };
