import axios from 'axios';

// Store picked in the header's location switcher (admins only; managers are fixed to theirs)
export const LOCATION_STORAGE_KEY = 'admin_location_id';

const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('admin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const locationId = localStorage.getItem(LOCATION_STORAGE_KEY);
  if (locationId) {
    config.headers['X-Location-Id'] = locationId;
  }
  // Merchant panel reuses the admin operations pages. For a vendor session, send their calls to the
  // vendor-scoped endpoints: /admin/* -> /vendor/* and the shared /bookings* -> /vendor/bookings*.
  // The backend bounds those routes to the vendor's own stores.
  let user = null;
  try { user = JSON.parse(localStorage.getItem('admin_user') || 'null'); } catch { user = null; }
  if (user?.role === 'vendor' && typeof config.url === 'string') {
    const u = config.url;
    if (u.startsWith('/admin/')) config.url = `/vendor/${u.slice('/admin/'.length)}`;
    else if (u === '/bookings' || u.startsWith('/bookings/') || u.startsWith('/bookings?')) config.url = `/vendor${u}`;
    // Catalogue listing (MV-2): the reused catalogue pages read the public /categories endpoints;
    // a merchant session must read its own vendor-scoped catalogue instead.
    else if (u === '/categories' || u.startsWith('/categories/') || u.startsWith('/categories?')) config.url = `/vendor${u}`;
    // Wallet packages (MV-3): the reused Wallet Packages page lists via the public /wallet/packages;
    // a merchant session reads its own vendor-scoped packages. (Package CRUD and wallet credits go through
    // /admin/*, already rewritten above.)
    else if (u === '/wallet/packages' || u.startsWith('/wallet/packages?')) config.url = `/vendor${u}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('admin_token');
      window.location.href = '/login';
    }
    return Promise.reject(error.response?.data || error);
  }
);

export default api;
