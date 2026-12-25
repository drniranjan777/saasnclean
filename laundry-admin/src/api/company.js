import axios from 'axios';
import { country, isArabic } from '../i18n';

/**
 * Company Code: one panel for every client, each with a server of its own. At sign-in the code is looked up in the
 * company directory (laundry-directory), and from then on this browser talks to that client's server.
 *
 * Built without VITE_DIRECTORY_URL the panel works for a single client as before: no code, and the API is the
 * panel's own address.
 */
const DIRECTORY = (import.meta.env.VITE_DIRECTORY_URL || '').replace(/\/+$/, '');
export const usesCompanyCode = !!DIRECTORY;

// The store panel and the Super Admin panel sign in apart, so each keeps its own company
export const STORE_COMPANY = 'admin_company';
export const SUPER_COMPANY = 'superadmin_company';

/** The company signed in to ({ code, name, apiUrl }), or null */
export const readCompany = (key) => {
  if (!usesCompanyCode) return null;
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    return c?.code && c?.apiUrl ? c : null;
  } catch { return null; }
};
export const saveCompany = (key, company) => {
  if (company) localStorage.setItem(key, JSON.stringify(company));
};

/**
 * Where the owner of a free trial goes after logging out: the sign-in on our website, which opens their store again (and
 * ?out also ends the sign-in there). Null for everyone else: a client's own store and a trial's staff have no account on
 * the website, so they stay on the panel's login page.
 */
const WEBSITE = (import.meta.env.VITE_WEBSITE_URL || '').replace(/\/+$/, '');
const ourSite = () => WEBSITE + (isArabic ? '/uae/ar' : country.code === 'AE' ? '/uae' : '');
/** A visitor in the website's look-only demo: back to the website, there is nothing to sign in to here. Null for others. */
export const demoWebsite = () => (WEBSITE && /^DEMO(IN|AE)$/.test(readCompany(STORE_COMPANY)?.code) ? ourSite() : null);
export const websiteLogin = (role) => {
  if (!WEBSITE || role !== 'admin' || !readCompany(STORE_COMPANY)?.apiUrl.includes('/trials/')) return null;
  return demoWebsite() || `${ourSite()}/login?out=1`;
};

/** The sign-in of the trial accounts made on our website; null when this panel has no website */
export const websiteAccounts = () => (WEBSITE ? `${ourSite()}/login?account=1` : null);

/** Address of the API: the company's server. With codes on and no company there is none (sign in first). */
export const apiBase = (key) => (usesCompanyCode ? readCompany(key)?.apiUrl || '' : '/api/v1');

/** Look a code up. Throws { message } to show as it is. */
export const findCompany = async (code) => {
  try {
    const res = await axios.get(`${DIRECTORY}/clients/${encodeURIComponent(code.trim())}`, { timeout: 15000 });
    const c = res.data?.data;
    if (!c?.apiUrl) throw new Error('bad answer');
    return { code: c.code, name: c.name, apiUrl: c.apiUrl };
  } catch (err) {
    throw { message: err.response?.data?.message || "Can't check the Company Code right now. Check your internet connection and try again." };
  }
};

/** Uploaded pictures (/uploads/…) are on the company's server, not beside the panel. Full addresses stay as they are. */
export const mediaUrl = (path) => {
  const base = readCompany(STORE_COMPANY)?.apiUrl;
  if (!path || !base || !String(path).startsWith('/uploads/')) return path;
  return base.replace(/\/api\/v1$/, '') + path;
};

const TOKENS = { [STORE_COMPANY]: ['admin_token', 'admin_user'], [SUPER_COMPANY]: ['superadmin_token', 'superadmin_user'] };

/**
 * Run once when the panel opens. A sign-in from before Company Codes has no server to go to: sign in again.
 *
 * Another tab signed in to a different company: this one still shows the old company's data, and would send its next
 * change to the new company's server. Reload it before that can happen.
 */
export const startCompany = () => {
  if (!usesCompanyCode) return;
  Object.entries(TOKENS).forEach(([key, items]) => { if (!readCompany(key)) items.forEach((i) => localStorage.removeItem(i)); });
  const code = (json) => { try { return JSON.parse(json || 'null')?.code || null; } catch { return null; } };
  window.addEventListener('storage', (e) => {
    const here = window.location.pathname.startsWith('/superadmin') ? SUPER_COMPANY : STORE_COMPANY;
    if (e.key === here && code(e.oldValue) !== code(e.newValue)) window.location.reload();
  });
};

/** The business's name in messages to its customers and on printed pages */
export const businessName = () => readCompany(window.location.pathname.startsWith('/superadmin') ? SUPER_COMPANY : STORE_COMPANY)?.name || 'NClean';
