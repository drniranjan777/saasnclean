import axios from 'axios';
import { apiBase, demoWebsite, STORE_COMPANY } from './company';
import { isArabic, tReport } from '../i18n';

/** Window event: the server refused a request because the business's subscription has ended */
export const SUBSCRIPTION_ENDED = 'store-subscription-ended';

// Store picked in the header's location switcher (admins only; managers are fixed to theirs). Each tab keeps its own
// pick in sessionStorage ('' for "All locations"); localStorage holds the last pick made in any tab, only as the
// default for tabs opened later.
export const LOCATION_STORAGE_KEY = 'admin_location_id';

/** The store this tab shows: its own pick, else the default for new tabs (null or '': all locations) */
export const readLocationId = () => {
  try {
    const own = sessionStorage.getItem(LOCATION_STORAGE_KEY);
    if (own !== null) return own;
  } catch { /* storage may be blocked */ }
  try { return localStorage.getItem(LOCATION_STORAGE_KEY); } catch { return null; }
};

/** Keep this tab on a store (null or '': all locations), without changing the default for new tabs */
export const pinLocationId = (id) => {
  try { sessionStorage.setItem(LOCATION_STORAGE_KEY, id || ''); } catch { /* storage may be blocked */ }
};

/** A pick in the header: this tab's store, and the default for tabs opened later */
export const saveLocationId = (id) => {
  pinLocationId(id);
  try {
    if (id) localStorage.setItem(LOCATION_STORAGE_KEY, id);
    else localStorage.removeItem(LOCATION_STORAGE_KEY);
  } catch { /* storage may be blocked */ }
};

/** A store that no longer exists: off this tab, and off the default for new tabs if it is that too */
export const forgetLocationId = (id) => {
  pinLocationId('');
  try {
    if (id && localStorage.getItem(LOCATION_STORAGE_KEY) === id) localStorage.removeItem(LOCATION_STORAGE_KEY);
  } catch { /* storage may be blocked */ }
};

/** No store picked, in this tab and in later ones (signing in to another company) */
export const forgetStorePick = () => saveLocationId('');

const api = axios.create({
  headers: { 'Content-Type': 'application/json' },
});

const SIGN_IN = /\/admin\/(trial-)?login$/;
api.interceptors.request.use((config) => {
  // Signing in: to the server the login page looked up, and with nothing from an earlier session
  if (SIGN_IN.test(config.url)) {
    config.baseURL = config.baseURL || apiBase(STORE_COMPANY);
    return config;
  }
  config.baseURL = apiBase(STORE_COMPANY);
  const token = localStorage.getItem('admin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const locationId = readLocationId();
  if (locationId) {
    config.headers['X-Location-Id'] = locationId;
  }
  // Links to a printed invoice open it in the panel's language
  if (isArabic && /\/invoice|\/pos\//.test(config.url)) config.params = { ...config.params, lang: 'ar' };
  return config;
});

// The API's answers (auth middleware) when the signed-in account may no longer use the panel at all: switched off,
// taken off its store, or its store closed. The sign-in itself gives some of them too; anywhere else they end the
// session (a plain "no permission" 403 does not: that is one refused step).
const SESSION_ENDED = /account has been blocked|not linked to a location|location is not active/i;

// Why this tab was signed out, for the login page to show once (it reloads, so the reason can't travel in state)
export const SIGNOUT_REASON_KEY = 'admin_signout_reason';
const SIGNOUT_TEXT = [
  [/account has been blocked/i, 'You were signed out because your account was switched off. Please contact the owner.'],
  [/not linked to a location/i, 'You were signed out because your account is no longer linked to a store. Please contact the owner.'],
  [/location is not active/i, 'You were signed out because your store was switched off. Please contact the owner.'],
];
// Also used by hooks/useStoreSession.js, which signs out an account that is no longer a store user
export const noteSignOut = (reason) => {
  const text = SIGNOUT_TEXT.find(([re]) => re.test(reason))?.[1] || reason;
  try { sessionStorage.setItem(SIGNOUT_REASON_KEY, text); } catch { /* storage may be blocked */ }
};

api.interceptors.response.use(
  // Reports are written by the server: shown in the panel's language
  (response) => (/\/admin\/reports/.test(response.config?.url || '') ? tReport(response.data) : response.data),
  (error) => {
    const status = error.response?.status;
    const signIn = SIGN_IN.test(error.config?.url || '');
    if (status === 402) window.dispatchEvent(new Event(SUBSCRIPTION_ENDED)); // context/SubscriptionContext.jsx shows the lock
    if (status === 401 && !signIn) {
      // Only a session that existed can "end"; a 401 with no token is just not signed in yet
      if (localStorage.getItem('admin_token')) noteSignOut('Your session ended. Please sign in again.');
      localStorage.removeItem('admin_token');
      window.location.href = demoWebsite() || '/login';
    } else if (status === 403 && !signIn && SESSION_ENDED.test(error.response?.data?.message || '')) {
      noteSignOut(error.response.data.message);
      localStorage.removeItem('admin_token');
      localStorage.removeItem('admin_user');
      window.location.href = '/login';
    }
    return Promise.reject(error.response?.data || error);
  }
);

export default api;
