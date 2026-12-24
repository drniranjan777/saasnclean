import axios from 'axios';
import { apiBase, SUPER_COMPANY } from './company';

/**
 * API client for the Super Admin panel (/superadmin). It has its own sign-in, kept apart from the store admin's:
 * a store admin token is never sent here and a Super Admin token is never sent to the store admin API.
 */
export const SUPER_TOKEN_KEY = 'superadmin_token';
export const SUPER_USER_KEY = 'superadmin_user';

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
