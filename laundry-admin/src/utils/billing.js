import api from '../api/axios';
import { tServer } from '../i18n';

/** ₹ with two decimals (amounts come from the API in rupees, worked out in paise on the server) */
export const rupee = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What went wrong, in the panel's language (compare err.message itself, never this) */
export const errMsg = (err, fallback = 'Something went wrong') => tServer(err?.message || err?.errors?.[0]?.msg || fallback);

/**
 * Open a server-rendered print page (invoice or tags). The window is opened synchronously, inside the click,
 * so browsers don't block it as a popup; its address is set once the signed link arrives.
 * getUrl: async () => url
 */
export async function openPrintWindow(getUrl) {
  const win = window.open('', '_blank');
  // Blocked: stop before asking for the link, so no print or reprint is logged for a page that never opened.
  if (!win) throw new Error('The browser blocked the print window. Allow pop-ups for this site, then try again.');
  win.opener = null;
  win.document.title = 'Preparing…';
  win.document.body.innerHTML = '<p style="font-family:sans-serif;padding:24px;color:#555">Preparing the print view…</p>';
  try {
    const url = await getUrl();
    if (win.closed) throw new Error('The print window was closed before it loaded.');
    win.location.href = url;
    return url;
  } catch (err) {
    if (!win.closed) win.close();
    throw err;
  }
}

/** Signed print link for an invoice. size: a4 | a5 | 80mm | 58mm (default: the store's setting) */
export const invoiceLink = async (invoiceId, { size, print = true } = {}) => {
  const res = await api.post(`/admin/invoices/${invoiceId}/link`, { size, print });
  return res.data.url;
};

export const GARMENT_STATUSES = ['received', 'washing', 'dry_cleaning', 'ironing', 'quality_check', 'packed', 'ready', 'delivered'];
export const PAPER_SIZES = [
  { value: 'a4', label: 'A4' }, { value: 'a5', label: 'A5' }, { value: '80mm', label: 'Thermal 80 mm' }, { value: '58mm', label: 'Thermal 58 mm' },
];
export const LABEL_SIZES = [
  { value: '50x25', label: '50 × 25 mm' }, { value: '50x30', label: '50 × 30 mm' }, { value: '40x25', label: '40 × 25 mm' }, { value: 'a4', label: 'A4 sheet (3 × 8)' },
];

/** partially_paid → 'Partially Paid' */
export const label = (s) => tServer(String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));

const BADGE = {
  verified: 'bg-green-100 text-green-700', approved: 'bg-green-100 text-green-700', discrepancy: 'bg-amber-100 text-amber-800',
  finalized: 'bg-green-100 text-green-700', pending: 'bg-amber-100 text-amber-800',
  paid: 'bg-green-100 text-green-700', partially_paid: 'bg-amber-100 text-amber-800', refunded: 'bg-gray-200 text-gray-600', unpaid: 'bg-red-100 text-red-700', overpaid: 'bg-blue-100 text-blue-700',
  issued: 'bg-green-100 text-green-700', cancelled: 'bg-gray-200 text-gray-600',
};
export const badgeClass = (v) => BADGE[v] || 'bg-gray-100 text-gray-600';

/** Everything the catalogue offers (for adding garments / extra pieces), store prices when a store is given */
export async function loadCatalogue(locationId) {
  const cats = await api.get('/categories');
  const list = cats.data || [];
  const groups = await Promise.all(list.map(c => api.get(`/categories/${c.id}/items`, { params: { limit: 200, ...(locationId ? { locationId } : {}) } })
    .then(r => (r.data?.items || []).map(i => ({ ...i, categoryName: c.name })))
    .catch(() => [])));
  return groups.flat().sort((a, b) => a.name.localeCompare(b.name));
}
