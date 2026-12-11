import api from './axios';

// Vendor self-service endpoints (Phase 3 + Phase 4). Every call is scoped to the signed-in
// vendor by the backend; the store switcher's X-Location-Id header narrows it to one store.
// The axios response interceptor already unwraps to the { success, message, data } envelope.
export const vendorApi = {
  me: () => api.get('/vendor/me'),
  entitlements: () => api.get('/vendor/entitlements'),
  dashboard: () => api.get('/vendor/dashboard'),
  orders: (params) => api.get('/vendor/orders', { params }),
  order: (id) => api.get(`/vendor/orders/${id}`),
  stores: () => api.get('/vendor/stores'),
  createStore: (body) => api.post('/vendor/stores', body),
  updateStore: (id, body) => api.put(`/vendor/stores/${id}`, body),

  staff: () => api.get('/vendor/staff'),
  createManager: (storeId, body) => api.post(`/vendor/stores/${storeId}/managers`, body),
  updateStaff: (id, body) => api.put(`/vendor/staff/${id}`, body),

  promos: () => api.get('/vendor/promos'),
  createPromo: (body) => api.post('/vendor/promos', body),
  updatePromo: (id, body) => api.put(`/vendor/promos/${id}`, body),

  balance: () => api.get('/vendor/balance'),
  withdrawals: () => api.get('/vendor/withdrawals'),
  requestWithdrawal: (body) => api.post('/vendor/withdrawals', body),

  // Unified POS (counter billing), scoped to the vendor's own stores
  posCreate: (body) => api.post('/vendor/pos/create-order', body),
  posOrders: (params) => api.get('/vendor/pos/orders', { params }),
  posStats: () => api.get('/vendor/pos/stats'),
  posOrder: (id) => api.get(`/vendor/pos/orders/${id}`),
};

export default vendorApi;
