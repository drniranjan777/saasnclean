import axios from 'axios';
import { apiBase, SUPER_COMPANY } from './company';

/**
 * API client for the Super Admin panel (/superadmin). It has its own sign-in, kept apart from the store admin's:
 * a store admin token is never sent here and a Super Admin token is never sent to the store admin API.
 */
export const SUPER_TOKEN_KEY = 'superadmin_token';
export const SUPER_USER_KEY = 'superadmin_user';

// Our own sign-in, put aside while one of the stores made here is open (Website → Stores), so there is a way back
const HOME_KEY = 'superadmin_home';
const PARTS = [SUPER_COMPANY, SUPER_TOKEN_KEY, SUPER_USER_KEY];
export const forgetHome = () => localStorage.removeItem(HOME_KEY);
export const readHome = () => { try { return JSON.parse(localStorage.getItem(HOME_KEY) || 'null'); } catch { return null; } };
/**
 * Signs in to a store's Super Admin with a pass from our server. We stay signed in until the store has let us in: signed out
 * first, a refresh of this page in the background would send the browser to the plain sign-in instead.
 */
export const openStore = ({ code, ticket }) => {
  localStorage.setItem(HOME_KEY, JSON.stringify(PARTS.map((k) => localStorage.getItem(k))));
  window.location.assign(`/superadmin/login?code=${code}#ticket=${ticket}`); // after #: in no server's log
};
export const goHome = () => {
  const home = readHome();
  forgetHome();
  PARTS.forEach((k, i) => (home?.[i] ? localStorage.setItem(k, home[i]) : localStorage.removeItem(k)));
  window.location.assign('/superadmin/website/stores');
};

const superApi = axios.create({
  headers: { 'Content-Type': 'application/json' },
});

superApi.interceptors.request.use((config) => {
  // Signing in: to the server the login page looked up, and with nothing from an earlier session
  if (String(config.url).endsWith('/login')) {
    config.baseURL = `${config.baseURL || apiBase(SUPER_COMPANY)}/superadmin`;
    return config;
  }
  config.baseURL = `${apiBase(SUPER_COMPANY)}/superadmin`;
  const token = localStorage.getItem(SUPER_TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

superApi.interceptors.response.use(
  (response) => response.data,
  (error) => {
    // Signed out or deactivated: back to the Super Admin sign-in (not for a failed sign-in itself)
    const status = error.response?.status;
    if ((status === 401 || status === 403) && !error.config?.url?.endsWith('/login')) {
      localStorage.removeItem(SUPER_TOKEN_KEY);
      localStorage.removeItem(SUPER_USER_KEY);
      window.location.href = '/superadmin/login';
    }
    return Promise.reject(error.response?.data || error);
  }
);

export default superApi;
