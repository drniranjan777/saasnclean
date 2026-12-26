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
 * The invoice link sent to a customer (…/invoice/0013-k7m2p9xq): short enough for a message, and it doesn't expire. It
 * belongs to the order, so after a correction it opens the new invoice. The key can't be worked out from the order number.
 */
const KEY_LETTERS = '0123456789abcdefghjkmnpqrstvwxyz'; // 32, without the ones that look alike
const keyDigest = (bookingId) => crypto.createHmac('sha256', env.JWT_SECRET).update(`customer-invoice:${bookingId}`).digest();
const invoiceKey = (bookingId) => [...keyDigest(bookingId).subarray(0, 8)].map(b => KEY_LETTERS[b % 32]).join('');
/** Links sent before had 24 hexadecimal digits: they keep working */
const oldInvoiceKey = (bookingId) => keyDigest(bookingId).toString('hex').slice(0, 24);
const isInvoiceKey = (key, bookingId) => [invoiceKey(bookingId), oldInvoiceKey(bookingId)].some(k => k.length === key.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(k)));
/** { orderNumber, key } of what follows /invoice/ in a link, or null */
const readInvoiceLink = (text) => {
  const [, orderNumber, key] = /^(.{1,40})-([0-9a-f]{24}|[0-9a-hjkmnp-tv-z]{8})$/i.exec(String(text)) || [];
  return orderNumber ? { orderNumber, key: key.toLowerCase() } : null;
};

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
  a5: '@page { size: A5; margin: MARGINmm; } .sheet { max-width: 132mm; } body { font-size: calc(var(--fs) - 1.5px); } .page { line-height: 1.35; } .page .logo { max-height: 15mm; max-width: 26mm; } .page .facts { margin: 3mm 0; padding: 2mm 3mm; } .page .parties { margin-bottom: 3mm; } .page .items td, .page .items th { padding: 1.1mm 2mm; } .page .aside { gap: 2.5mm 5mm; } .page .bottom { margin-top: 3mm; } .page .closing, .page .end { margin-top: 2mm; } .page .end { padding-top: 1.5mm; } .page .price .sum td { padding: .15mm 2.5mm; } .page .price .sum tr.grand td { padding: 1mm 2.5mm; } .page .scan img { width: 27mm; height: 27mm; margin: 1.2mm auto; } .page .scan .box-title { padding: 1mm 3mm; } .page .pay-id { padding-bottom: 1.2mm; }',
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
.receipt, .receipt .muted, .receipt .sum tr.due td { color: #000; }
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
body { font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, "Noto Sans Arabic", "Geeza Pro", Tahoma, sans-serif; font-size: var(--fs); color: #111; margin: 0; background: #f3f4f6; }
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

/** An amount: read left to right in an Arabic invoice too */
const cash = (n, before = '') => (ARABIC ? `<bdi dir="ltr">${before}${esc(money(n))}</bdi>` : `${before}${esc(money(n))}`);

/** Totals rows shared by both layouts: [label, value (HTML), className] */
const summaryRows = (inv, show, t) => {
  const rows = [[t('Total garments'), String(Number(inv.totalGarments) || 0), 'muted']];
  rows.push([t('Subtotal'), cash(inv.subtotal), '']);
  if (show.discount && Number(inv.discount) > 0) rows.push([t('Discount'), cash(inv.discount, '− '), '']);
  if (Number(inv.deliveryFee) > 0) rows.push([t('Pickup & delivery'), cash(inv.deliveryFee), '']);
  if (Number(inv.taxTotal) > 0) {
    rows.push([`${t('Taxable amount')}${inv.taxMode === 'inclusive' ? ` (${t(`${TAX.name} included`)})` : ''}`, cash(inv.taxableAmount), 'muted']);
    if (!TAX.split) rows.push([`${t(TAX.name)} ${Number(inv.gstRate)}%`, cash(inv.taxTotal), 'muted']);
    else if (Number(inv.igst) > 0) rows.push([`IGST ${Number(inv.gstRate)}%`, cash(inv.igst), 'muted']);
    else {
      rows.push([`CGST ${Number(inv.gstRate) / 2}%`, cash(inv.cgst), 'muted']);
      rows.push([`SGST ${Number(inv.gstRate) / 2}%`, cash(inv.sgst), 'muted']);
    }
  }
  if (Number(inv.roundOff) !== 0) rows.push([t('Round-off'), cash(inv.roundOff), 'muted']);
  rows.push([t('Grand total'), cash(inv.total), 'grand']);
  if (show.balance) {
    rows.push([t('Amount paid'), cash(inv.payment?.amountPaid), '']);
    rows.push([t('Balance due'), cash(inv.payment?.balanceDue), Number(inv.payment?.balanceDue) > 0 ? 'b due' : 'b']);
    if (Number(inv.payment?.creditDue) > 0) rows.push([t('Credit due to customer'), cash(inv.payment.creditDue), 'b']);
  }
  return rows;
};
const sumRows = (inv, show, t) => summaryRows(inv, show, t).map(([k, v, cls]) => `<tr class="${cls}"><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('');

/** The store's payment QR code, while something is left to pay: { src, id }, or null. Only an uploaded picture. */
const payQr = (inv, pay) => {
  if (!pay || inv.status === 'cancelled' || !(Number(inv.payment?.balanceDue) > 0)) return null;
  return /^(\/uploads\/[\w./-]+|https?:\/\/[^\s"'<>\\]+)$/.test(pay.qrUrl || '') ? { src: pay.qrUrl, id: String(pay.id || '').trim() } : null;
};
const SCAN = IN_INDIA ? 'Scan to pay via UPI' : 'Scan to pay';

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
const lineRate = (l) => (l.kg ? (l.kgRate === null ? '—' : cash(l.kgRate)) : cash(l.unitPrice));
/** " (9 clothes)" that a weight has in it */
const clothes = (l, t) => (l.kg && l.pieces ? ` <span class="nowrap">(${isArabic(t) ? arabicPieces(l.pieces) : `${l.pieces} ${l.pieces === 1 ? 'piece' : 'clothes'}`})</span>` : '');
const arabicPieces = (n) => (n === 1 ? 'قطعة واحدة' : n === 2 ? 'قطعتان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} قطع` : `${n} قطعة`);

/** Tag numbers in as few words as they take: "NCL-MAIN-0013-001 to 006, 009" */
const tagsText = (tags, t) => {
  const runs = [];
  for (const tag of tags) {
    const [, head, digits] = /^(.*?)(\d{1,9})$/.exec(tag) || [null, tag, ''];
    const last = runs[runs.length - 1];
    if (last && digits && last.head === head && last.to.length === digits.length && Number(digits) === Number(last.to) + 1) last.to = digits;
    else runs.push({ head, from: digits, to: digits });
  }
  return runs.map((r, i) => {
    const from = `${i && runs[i - 1].head === r.head && r.from ? '' : r.head}${r.from}`;
    return `<bdi class="nowrap" dir="ltr">${esc(from)}</bdi>${r.to === r.from ? '' : ` ${Number(r.to) - Number(r.from) === 1 ? '&amp;' : t('to')} ${esc(r.to)}`}`;
  }).join(', ');
};

const lineDesc = (l, show, t) => {
  const service = show.serviceType && l.service ? serviceText(l, t) : '';
  let out = `<div class="name">${both(l.name, l.nameAr, t)}${clothes(l, t)}</div>`;
  const about = [service, show.garmentDetails && l.description ? esc(l.description) : ''].filter(Boolean).join(' · ');
  if (about) out += `<div class="muted small">${about}</div>`;
  if (show.garmentDetails && l.tags?.length) out += `<div class="muted tags">${t(l.tags.length > 1 ? 'Tags:' : 'Tag:')} ${tagsText(l.tags, t)}</div>`;
  const picture = linePicture(l, show, 11);
  return picture ? `<div class="with-pic">${picture}<div>${out}</div></div>` : out;
};

/** A phone number: read left to right in an Arabic invoice too */
const ltr = (text) => (ARABIC ? `<bdi dir="ltr">${esc(text)}</bdi>` : esc(text));

/** Full-page invoice (A4 / A5; on a phone's screen the same page folds into one column) */
const pageInvoice = (inv, t, pay) => {
  const m = inv.meta || {};
  const show = m.show || {};
  const s = inv.seller || {};
  const c = inv.customer || {};
  const date = (value, format = m.dateFormat) => fmtDate(value, format, isArabic(t) ? ARABIC_MONTHS : MONTHS);
  const lines = inv.lines || [];
  const payments = show.paymentHistory ? inv.payments || [] : [];
  const discounts = show.discount && lines.some(l => Number(l.discount) > 0);
  const state = inv.payment?.paymentState;
  const qr = payQr(inv, pay);
  const facts = [
    [t('Invoice no.'), `<bdi dir="ltr">${esc(inv.invoiceNumber)}</bdi>${inv.revision > 1 ? ` <span class="muted">(${t('rev')} ${Number(inv.revision)})</span>` : ''}`],
    [t('Invoice date'), date(inv.issuedAt)],
    [t('Order no.'), `<bdi dir="ltr">${esc(m.orderNumber)}</bdi>`],
    show.pickupDate && m.pickupDate && [t('Pickup date'), date(m.pickupDate)],
    show.deliveryDate && m.deliveryDate && [t('Expected delivery'), date(m.deliveryDate)],
  ].filter(Boolean);
  const more = [
    show.orderSource && m.orderSource && [t('Order source'), esc(t(m.orderSource))],
    m.paymentMethod && [t('Payment method'), esc(t(m.paymentMethod))],
    m.placeOfSupply && [t('Place of supply'), esc(t(m.placeOfSupply))],
    s.hsnCode && Number(inv.taxTotal) > 0 && [t('SAC'), esc(s.hsnCode)],
  ].filter(Boolean);
  const paid = payments.map(p => `<tr><td class="nowrap">${date(p.at)}</td><td>${esc(t(p.kind === 'refund' ? 'Refund' : p.method.toUpperCase()))}${p.reference || p.gatewayPaymentId ? ` <span class="muted small ref">${esc(p.reference || p.gatewayPaymentId)}</span>` : ''}</td><td class="num">${cash(p.amount, p.kind === 'refund' ? '− ' : '')}</td></tr>`).join('');
  return `
<div class="sheet page${m.template === 'compact' ? ' compact' : ''}">
  ${inv.status === 'cancelled' ? `<div class="void">${t('CANCELLED')}</div>` : ''}
  ${m.header ? `<div class="center muted small top-note">${esc(m.header)}</div>` : ''}
  <div class="head">
    <div class="seller">
      ${show.logo && s.logoUrl ? `<img class="logo" src="${esc(s.logoUrl)}" alt="">` : ''}
      <div>
        <div class="brand"><bdi>${esc(s.companyName)}</bdi></div>
        ${s.legalName && s.legalName !== s.companyName ? `<div>${esc(s.legalName)}</div>` : ''}
        ${s.branchName && s.branchName !== s.companyName ? `<div>${esc(s.branchName)}${s.branchCode ? ` (${esc(s.branchCode)})` : ''}</div>` : ''}
        ${s.address ? `<div class="muted">${esc(s.address)}</div>` : ''}
        <div class="muted">${[s.phone && `${t('Ph:')} ${ltr(s.phone)}`, s.email && esc(s.email), s.website && esc(s.website)].filter(Boolean).map(x => `<span class="nowrap">${x}</span>`).join(' · ')}</div>
        ${s.gstin ? `<div><span class="muted">${t(TAX.id)}:</span> <span class="b">${esc(s.gstin)}</span></div>` : ''}
      </div>
    </div>
    <div class="title">
      <div class="word">${esc(t(m.title || 'Tax Invoice'))}</div>
      ${STATE_LABEL[state] ? `<div class="state ${state}">${esc(t(STATE_LABEL[state]))}</div>` : ''}
    </div>
  </div>

  <div class="facts">${facts.map(([k, v]) => `<div><div class="label">${k}</div><div class="fact">${v}</div></div>`).join('')}</div>

  <div class="parties">
    <div>
      <div class="label">${t('Bill to')}</div>
      <div class="b">${esc(t(c.name))}</div>
      ${show.customerPhone && c.phone ? `<div>${ltr(phoneText(c.phone))}</div>` : ''}
      ${show.customerAddress && c.address ? `<div class="muted">${esc(c.address)}</div>` : ''}
    </div>
    ${more.length ? `<table class="more">${more.map(([k, v]) => `<tr><td class="muted">${k}</td><td>${v}</td></tr>`).join('')}</table>` : ''}
  </div>

  <table class="items">
    <thead><tr><th class="sn">#</th><th>${t('Description')}</th><th class="num wide">${t('Rate')}</th><th class="num wide">${t('Qty')}</th>${discounts ? `<th class="num wide">${t('Disc.')}</th>` : ''}<th class="num">${t('Amount')}</th></tr></thead>
    <tbody>
      ${lines.map(l => `<tr><td class="sn">${Number(l.sn)}</td><td>${lineDesc(l, show, t)}<div class="folded">${lineQty(l, t)}${l.kg && l.kgRate === null ? '' : ` × ${lineRate(l)}`}${discounts && Number(l.discount) > 0 ? ` · ${t('Disc.')} ${cash(l.discount)}` : ''}</div></td><td class="num wide">${lineRate(l)}</td><td class="num wide">${lineQty(l, t)}</td>${discounts ? `<td class="num wide">${Number(l.discount) > 0 ? cash(l.discount) : '—'}</td>` : ''}<td class="num b">${cash(l.lineTotal)}</td></tr>`).join('')}
    </tbody>
  </table>

  <div class="bottom">
    <div class="aside">
      ${qr ? `<div class="scan"><div class="box-title">${t(SCAN)}</div><img src="${esc(qr.src)}" alt="${t(SCAN)}">${qr.id ? `<div class="pay-id">${IN_INDIA ? 'UPI ID: ' : ''}${ltr(qr.id)}</div>` : ''}</div>` : ''}
      ${paid ? `<div class="history"><div class="label">${t('Payment history')}</div><table class="pay">${paid}</table></div>` : ''}
    </div>
    <div class="price"><div class="box-title">${t('Price details')}</div><table class="sum">${sumRows(inv, show, t)}</table></div>
  </div>

  <div class="closing">
    ${show.terms && m.terms ? `<div class="terms"><div class="label">${t('Terms &amp; conditions')}</div>${esc(t(m.terms))}</div>` : ''}
    ${m.instructions ? `<div class="terms"><div class="label">${t('Instructions')}</div>${esc(m.instructions)}</div>` : ''}
    ${show.signature || (show.seal && s.sealUrl) ? `<div class="sign">
      ${show.seal && s.sealUrl ? `<img class="seal" src="${esc(s.sealUrl)}" alt="">` : ''}
      ${show.signature ? `<div class="center">${s.signatureUrl ? `<img class="signature" src="${esc(s.signatureUrl)}" alt="">` : '<div class="signature"></div>'}<div class="muted small signer">${t('Authorised signatory')}<br>${esc(s.companyName)}</div></div>` : ''}
    </div>` : ''}
    <div class="end">
      ${show.thankYou && m.thankYou ? `<div class="b thanks">${esc(t(m.thankYou))}</div>` : ''}
      ${m.footer ? `<div class="muted small">${esc(m.footer)}</div>` : ''}
      <div class="muted small">${t('This is a computer-generated invoice.')}</div>
    </div>
  </div>
</div>`;
};

/** Thermal receipt (80 mm / 58 mm) */
const receiptInvoice = (inv, t, pay) => {
  const m = inv.meta || {};
  const show = m.show || {};
  const s = inv.seller || {};
  const c = inv.customer || {};
  const date = (value, format = m.dateFormat) => fmtDate(value, format, isArabic(t) ? ARABIC_MONTHS : MONTHS);
  const qr = payQr(inv, pay);
  const about = (l) => [show.serviceType && l.service ? serviceText(l, t) : '', show.garmentDetails && l.description ? esc(l.description) : ''].filter(Boolean).join(' · ');
  return `
<div class="sheet receipt">
  ${inv.status === 'cancelled' ? `<div class="center b">*** ${t('CANCELLED')} ***</div>` : ''}
  ${m.header ? `<div class="center small text">${esc(m.header)}</div>` : ''}
  <div class="center">
    ${show.logo && s.logoUrl ? `<img src="${esc(s.logoUrl)}" alt="" style="max-height:14mm;max-width:44mm"><br>` : ''}
    <div class="brand"><bdi>${esc(s.companyName)}</bdi></div>
    ${s.branchName && s.branchName !== s.companyName ? `<div>${esc(s.branchName)}</div>` : ''}
    ${s.address ? `<div class="small">${esc(s.address)}</div>` : ''}
    ${s.phone ? `<div class="small">${t('Ph:')} ${ltr(s.phone)}</div>` : ''}
    ${s.gstin ? `<div class="small">${t(TAX.id)}: ${esc(s.gstin)}</div>` : ''}
  </div>
  <div class="title">${esc(t(m.title || 'Tax Invoice'))}</div>
  <table class="kv">
    <tr><td>${t('Invoice no.')}</td><td class="num b"><bdi dir="ltr">${esc(inv.invoiceNumber)}</bdi></td></tr>
    <tr><td>${t('Date')}</td><td class="num">${date(inv.issuedAt)}</td></tr>
    <tr><td>${t('Order no.')}</td><td class="num"><bdi dir="ltr">${esc(m.orderNumber)}</bdi></td></tr>
    ${show.orderSource ? `<tr><td>${t('Source')}</td><td class="num">${esc(t(m.orderSource))}</td></tr>` : ''}
    <tr><td>${t('Customer')}</td><td class="num">${esc(t(c.name))}</td></tr>
    ${show.customerPhone && c.phone ? `<tr><td>${t('Phone')}</td><td class="num">${ltr(phoneText(c.phone))}</td></tr>` : ''}
    ${show.deliveryDate && m.deliveryDate ? `<tr><td>${t('Delivery')}</td><td class="num b">${date(m.deliveryDate)}</td></tr>` : ''}
  </table>
  <table class="lines">
    <tr class="b head"><td>${t('Item')}</td><td class="num">${t('Amount')}</td></tr>
    ${(inv.lines || []).map(l => `<tr><td colspan="2" class="first">${linePicture(l, show, 7)}<span class="b">${both(l.name, l.nameAr, t)}</span>${clothes(l, t)}${about(l) ? `<div class="small">${about(l)}</div>` : ''}</td></tr>
    <tr class="last"><td>${lineQty(l, t)}${l.kg && l.kgRate === null ? '' : ` × ${lineRate(l)}`}${Number(l.discount) > 0 && show.discount ? ` ${cash(l.discount, '− ')}` : ''}</td><td class="num b">${cash(l.lineTotal)}</td></tr>`).join('')}
  </table>
  <table class="sum">${sumRows(inv, show, t)}</table>
  ${show.paymentHistory && (inv.payments || []).length ? `<div class="rule"></div><table class="small">${inv.payments.map(p => `<tr><td>${date(p.at, 'DD/MM/YYYY')} ${esc(t(p.kind === 'refund' ? 'Refund' : p.method.toUpperCase()))}</td><td class="num">${cash(p.amount, p.kind === 'refund' ? '− ' : '')}</td></tr>`).join('')}</table>` : ''}
  ${qr ? `<div class="rule"></div><div class="keep scan"><div class="b">${t(SCAN)}</div><img src="${esc(qr.src)}" alt="${t(SCAN)}">${qr.id ? `<div class="small pay-id">${ltr(qr.id)}</div>` : ''}</div>` : ''}
  ${show.terms && m.terms ? `<div class="rule"></div><div class="small text">${esc(t(m.terms))}</div>` : ''}
  ${m.instructions ? `<div class="rule"></div><div class="small text">${esc(m.instructions)}</div>` : ''}
  ${show.thankYou && m.thankYou ? `<div class="center b" style="margin-top:2.5mm">${esc(t(m.thankYou))}</div>` : ''}
  ${m.footer ? `<div class="center small text">${esc(m.footer)}</div>` : ''}
</div>`;
};

const INVOICE_CSS = `
.nowrap { white-space: nowrap; } .num { text-align: end; font-variant-numeric: tabular-nums; }
.small { font-size: .86em; } .center { text-align: center; }
.page { line-height: 1.45; color: #1f2937; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .page .muted { color: #5b6472; }
.label { font-size: .76em; text-transform: uppercase; letter-spacing: .06em; color: #5b6472; font-weight: 600; margin-bottom: .5mm; }
.top-note { margin-bottom: 4mm; }
.page .head { display: flex; justify-content: space-between; gap: 6mm; align-items: flex-start; }
.seller { display: flex; gap: 4mm; align-items: flex-start; min-width: 0; flex: 1; overflow-wrap: anywhere; } .logo { max-width: 34mm; max-height: 20mm; object-fit: contain; flex: none; }
.brand { font-size: 1.5em; font-weight: 700; line-height: 1.2; color: #143a44; margin-bottom: .8mm; }
.page .title { text-align: end; flex: none; max-width: 45%; } .word { font-size: 1.55em; font-weight: 700; line-height: 1.2; color: #1F4E5A; text-transform: uppercase; letter-spacing: .03em; }
.state { display: inline-block; margin-top: 1.8mm; padding: .7mm 3mm; border-radius: 99px; font-size: .86em; font-weight: 700; background: #fdecec; color: #a61b1b; } .state.paid, .state.overpaid { background: #e4f5ea; color: #14652f; } .state.partially_paid { background: #fdf1dc; color: #8a5200; } .state.refunded { background: #edeff3; color: #3f4a5a; }
.facts { display: flex; flex-wrap: wrap; gap: 2.5mm 8mm; justify-content: space-between; margin: 5mm 0 4mm; padding: 3mm 4mm; background: #eef4f5; border-radius: 2mm; } .fact { font-weight: 700; white-space: nowrap; }
.parties { display: flex; justify-content: space-between; gap: 8mm; margin-bottom: 4.5mm; } .parties > div { min-width: 0; overflow-wrap: anywhere; }
.more { width: auto; } .more td { padding: 0 0 .4mm; vertical-align: top; } .more td + td { padding-inline-start: 4mm; text-align: end; font-weight: 600; }
.items th { background: #1F4E5A; color: #fff; text-align: start; padding: 2.2mm 2.5mm; font-size: .88em; font-weight: 600; white-space: nowrap; } .items th.num { text-align: end; }
.items th:not(:last-child), .page .sum tr.grand td:first-child { border-inline-end: 1px solid #1F4E5A; }
.items td { padding: 2.4mm 2.5mm; border-bottom: 1px solid #dfe4ea; vertical-align: top; } .items td.num, .sum .num, .pay .num { white-space: nowrap; } .items .sn { width: 8mm; color: #5b6472; } .items th.sn { color: #fff; }
.items tr { break-inside: avoid; } .items .name { font-weight: 600; overflow-wrap: anywhere; } .tags { font-size: .8em; } .folded { display: none; }
.bottom { display: flex; gap: 6mm; align-items: flex-start; justify-content: space-between; margin-top: 5mm; }
.aside { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 4mm 5mm; align-items: flex-start; }
.price, .page .scan { border: 1px solid #d5dce3; border-radius: 2mm; break-inside: avoid; overflow: hidden; } .price { width: 47%; flex: none; }
.box-title { background: #eef4f5; font-weight: 700; padding: 1.6mm 3mm; color: #143a44; }
.price .sum { margin: 1mm 0; } .price .sum td { padding: .9mm 3mm; } .page .sum tr.grand td { background: #1F4E5A; color: #fff; font-size: 1.15em; font-weight: 700; padding: 1.8mm 3mm; } .b td, .b.due td { font-weight: 700; } .page .sum tr.due td { color: #b3261e; }
.scan { text-align: center; } .page .scan img { display: block; width: 36mm; height: 36mm; object-fit: contain; margin: 2.5mm auto; } .page .scan .box-title { font-size: .95em; white-space: nowrap; } .page .pay-id { font-size: .86em; font-weight: 600; padding: 0 3mm 2.5mm; max-width: 56mm; margin: 0 auto; } .pay-id { overflow-wrap: anywhere; }
.history { flex: 1 1 58mm; min-width: 0; break-inside: avoid; } .pay td { padding: 1mm 0; font-size: .92em; border-bottom: 1px solid #e6eaef; vertical-align: top; } .pay td + td { padding-inline-start: 3mm; } .pay .ref { overflow-wrap: break-word; }
.closing { margin-top: 5mm; } .terms { margin-top: 3mm; font-size: .84em; color: #3f4a5a; white-space: pre-line; break-inside: avoid; } .terms .label { font-size: .9em; }
.sign { display: flex; justify-content: flex-end; align-items: flex-end; gap: 6mm; margin-top: 6mm; break-inside: avoid; } .seal { max-height: 20mm; max-width: 40mm; } .signature { display: block; height: 14mm; max-width: 50mm; margin: 0 auto; object-fit: contain; } .signer { border-top: 1px solid #aab3bf; padding: 1mm 3mm 0; }
.end { text-align: center; margin-top: 6mm; padding-top: 3mm; border-top: 1px solid #dfe4ea; break-inside: avoid; break-before: avoid; } .thanks { color: #143a44; font-size: 1.05em; }
.compact { line-height: 1.32; } .compact .facts { margin: 3mm 0; padding: 2mm 3mm; } .compact .parties { margin-bottom: 3mm; } .compact .items td, .compact .items th { padding: 1.3mm 2mm; } .compact .tags { display: none; } .compact .bottom, .compact .closing, .compact .end, .compact .sign { margin-top: 3mm; } .compact .price .sum td { padding: .5mm 3mm; }
.with-pic { display: flex; gap: 2.5mm; align-items: center; } .pic { object-fit: contain; flex: none; } .receipt .pic { float: inline-start; margin-inline-end: 1.5mm; }
.receipt { line-height: 1.35; } .receipt td { padding: .5mm 0; vertical-align: top; } .receipt .brand { font-size: 1.4em; color: #000; margin: 0; } .receipt .small { font-size: .9em; }
.receipt .title { text-align: center; font-weight: 700; font-size: 1.1em; text-transform: uppercase; letter-spacing: .04em; border: solid #000; border-width: 1px 0; margin: 2mm 0 1.5mm; padding: .8mm 0; }
.receipt .rule { border-top: 1px dashed #000; margin: 2mm 0; }
.receipt .text { white-space: pre-line; overflow-wrap: anywhere; }
.receipt .kv td:first-child { white-space: nowrap; } .receipt .kv td + td { padding-inline-start: 2mm; overflow-wrap: anywhere; }
.receipt .lines { margin-top: 1.5mm; border-bottom: 1px solid #000; } .receipt .lines .head td { border: solid #000; border-width: 1px 0; padding: .8mm 0; } .receipt .lines .first { padding-top: 1.2mm; overflow-wrap: anywhere; break-after: avoid; } .receipt .lines .last td { padding: 0 0 1.2mm; } .receipt .lines td.num, .receipt .sum td.num { white-space: nowrap; padding-inline-start: 2mm; } .receipt .lines .last + tr td { border-top: 1px dashed #999; }
.receipt .sum { margin-top: 1mm; } .receipt .sum tr.grand td { border: solid #000; border-width: 1px 0; font-size: 1.25em; font-weight: 700; padding: 1mm 0; }
.receipt .scan img { display: block; width: 36mm; height: 36mm; object-fit: contain; margin: 1.5mm auto; }
@media screen and (min-width: 700px) { .page { margin: 6mm auto; padding: 11mm; border-radius: 2mm; box-shadow: 0 1px 8px rgba(15,23,42,.12); } }
@media screen and (max-width: 640px) {
  .page { font-size: max(var(--fs), 14px); padding: 18px 16px 28px; } .page .wide, .page .sn { display: none; } .folded { display: block; color: #3f4a5a; margin-top: 2px; }
  .page .head { flex-direction: column; gap: 14px; } .page .title { max-width: none; width: 100%; text-align: start; display: flex; justify-content: space-between; align-items: center; } .state { margin: 0; } .word { font-size: 1.3em; }
  .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .parties { flex-direction: column; gap: 14px; } .more { width: 100%; }
  .bottom { flex-direction: column; } .price { width: 100%; order: -1; } .aside { width: 100%; } .page .scan { width: 100%; } .page .scan img { width: 210px; height: 210px; } .page .pay-id { max-width: none; font-size: 1em; }
}
`;

// Right to left: the layout turns by itself (start and end instead of left and right). Arabic letters aren't spaced out.
const RTL_CSS = `
[dir=rtl] .label, [dir=rtl] .word, [dir=rtl] .receipt .title { letter-spacing: 0; }
`;

const SIZES = ['a4', 'a5', '80mm', '58mm'];

/** Complete HTML document for an invoice view (from invoice.service invoiceView). pay: the store's payment QR code { qrUrl, id } */
const renderInvoiceHtml = (inv, { size, autoPrint = false, query = '', nonce = '', lang = '', customer = false, pay = null } = {}) => {
  const t = wordsIn(lang);
  const arabic = isArabic(t);
  const m = inv.meta || {};
  const paper = SIZES.includes(size) ? size : (SIZES.includes(m.paperSize) ? m.paperSize : 'a4');
  const roll = ROLLS[paper] ? paper : '';
  const copies = Math.max(1, Math.min(5, Number(m.copies) || 1));
  const body = roll ? receiptInvoice(inv, t, pay) : pageInvoice(inv, t, pay);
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
      remarks: [g.kg && `${Number(g.kg)} kg`, g.kg && g.pieces && `${g.pieces} pcs`, settings.tag?.showRemarks && g.remarks].filter(Boolean).join(' · '),
    };
  });
};

module.exports = { invoiceKey, oldInvoiceKey, isInvoiceKey, readInvoiceLink, signPrintLink, verifyPrintLink, printCsp, renderInvoiceHtml, renderTagsHtml, tagModels, esc, fmtDate, fmtTime, SIZES, LABELS };
