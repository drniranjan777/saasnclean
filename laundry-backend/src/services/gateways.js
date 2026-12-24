/**
 * Gateways that take the payment on a page of their own (Razorpay, with its own checkout in the app, is in
 * payment.service.js). Each has:
 *   needs   the settings that must be filled in
 *   create  opens a payment page: { reference, url }
 *   fetch   asks the gateway itself what happened: { state: 'paid' | 'open' | 'failed', paymentId, amount, currency }
 *   test    checks the keys: null when they work, else what is wrong
 * Amounts are whole numbers in the smallest unit (fils, cents). Nothing a browser or an app says counts as paid.
 */
const gatewayError = (message, statusCode = 502) => Object.assign(new Error(message), { statusCode });
const decimal = (minor) => (minor / 100).toFixed(2);
const minor = (value) => Math.round(Number(value) * 100);
const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

const http = async (name, url, { method = 'GET', headers = {}, json, form } = {}) => {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch { throw gatewayError(`Could not reach ${name}. Please try again.`); }
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
};

const stripe = {
  label: 'Stripe',
  needs: { config: [], secrets: ['secretKey'] },
  async create(c, p) {
    const r = await http('Stripe', 'https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: basic(c.secretKey, ''), 'Idempotency-Key': p.id },
      form: {
        mode: 'payment', success_url: p.returnUrl, cancel_url: p.returnUrl, client_reference_id: p.id, 'metadata[checkout]': p.id,
        'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': p.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(p.amount), 'line_items[0][price_data][product_data][name]': p.description,
      },
    });
    if (!r.ok || !r.data.url) throw gatewayError(`Stripe: ${r.data.error?.message || r.status}`);
    return { reference: r.data.id, url: r.data.url };
  },
  async fetch(c, row) {
    const r = await http('Stripe', `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(row.reference)}`, { headers: { Authorization: basic(c.secretKey, '') } });
    if (!r.ok) throw gatewayError(`Stripe: ${r.data.error?.message || r.status}`);
    const s = r.data;
    const mine = s.client_reference_id === row.id;
    return {
      state: s.payment_status === 'paid' && mine ? 'paid' : s.status === 'expired' ? 'failed' : 'open',
      paymentId: s.payment_intent || s.id, amount: s.amount_total, currency: String(s.currency || '').toUpperCase(),
    };
  },
  async test(c, { environment }) {
    if (!new RegExp(`^(sk|rk)_${environment}_`).test(c.secretKey)) return `This is not a ${environment} secret key (it starts with sk_${environment}_)`;
    const r = await http('Stripe', 'https://api.stripe.com/v1/balance', { headers: { Authorization: basic(c.secretKey, '') } });
    return r.ok ? null : r.status === 401 ? 'Stripe rejected the secret key' : `Stripe: ${r.data.error?.message || r.status}`;
  },
};

const paypalHost = (environment) => (environment === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
const paypalToken = async (c, environment) => {
  const r = await http('PayPal', `${paypalHost(environment)}/v1/oauth2/token`, { method: 'POST', headers: { Authorization: basic(c.clientId, c.clientSecret) }, form: { grant_type: 'client_credentials' } });
  if (!r.ok || !r.data.access_token) throw gatewayError(r.status === 401 ? 'PayPal rejected the Client ID or Secret' : `PayPal: ${r.data.error_description || r.status}`);
  return `Bearer ${r.data.access_token}`;
};
const paypal = {
  label: 'PayPal',
  needs: { config: ['clientId'], secrets: ['clientSecret'] },
  async create(c, p) {
    const r = await http('PayPal', `${paypalHost(p.environment)}/v2/checkout/orders`, {
      method: 'POST',
      headers: { Authorization: await paypalToken(c, p.environment), 'PayPal-Request-Id': p.id },
      json: {
        intent: 'CAPTURE',
        purchase_units: [{ custom_id: p.id, description: p.description, amount: { currency_code: p.currency, value: decimal(p.amount) } }],
        payment_source: { paypal: { experience_context: { return_url: p.returnUrl, cancel_url: p.returnUrl, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' } } },
      },
    });
    const link = (r.data.links || []).find((l) => ['payer-action', 'approve'].includes(l.rel));
    if (!r.ok || !link) throw gatewayError(`PayPal: ${r.data.details?.[0]?.description || r.data.message || r.status}`);
    return { reference: r.data.id, url: link.href };
  },
  async fetch(c, row) {
    const Authorization = await paypalToken(c, row.environment);
    const url = `${paypalHost(row.environment)}/v2/checkout/orders/${encodeURIComponent(row.reference)}`;
    let r = await http('PayPal', url, { headers: { Authorization } });
    if (r.status === 404) return { state: 'failed' }; // never approved, and PayPal has dropped it
    if (!r.ok) throw gatewayError(`PayPal: ${r.data.message || r.status}`);
    if (r.data.status === 'APPROVED') {
      // The customer agreed to pay: take the money (the same request id, so asking twice takes it once)
      r = await http('PayPal', `${url}/capture`, { method: 'POST', headers: { Authorization, 'PayPal-Request-Id': `capture-${row.id}`, Prefer: 'return=representation' }, json: {} });
      if (r.status === 422) {
        if (r.data.details?.[0]?.issue !== 'ORDER_ALREADY_CAPTURED') return { state: 'failed' };
        r = await http('PayPal', url, { headers: { Authorization } });
      }
      if (!r.ok) throw gatewayError(`PayPal: ${r.data.message || r.status}`);
    }
    const unit = r.data.purchase_units?.[0];
    const capture = unit?.payments?.captures?.[0];
    if (!capture) return { state: r.data.status === 'VOIDED' ? 'failed' : 'open' };
    const state = capture.status === 'COMPLETED' ? 'paid' : ['DECLINED', 'FAILED'].includes(capture.status) ? 'failed' : 'open';
    return { state, paymentId: capture.id, amount: minor(capture.amount?.value), currency: capture.amount?.currency_code };
  },
  async test(c, { environment }) {
    try { await paypalToken(c, environment); return null; } catch (error) { return error.message; }
  },
};

const PAYTABS_HOSTS = { AE: 'https://secure.paytabs.com', SA: 'https://secure.paytabs.sa', QA: 'https://secure-doha.paytabs.com' };
const paytabsHost = (country) => PAYTABS_HOSTS[country] || 'https://secure-global.paytabs.com';
const profileId = (c) => (/^\d+$/.test(c.profileId) ? Number(c.profileId) : c.profileId);
const paytabs = {
  label: 'PayTabs',
  needs: { config: ['profileId'], secrets: ['serverKey'] },
  async create(c, p) {
    const r = await http('PayTabs', `${paytabsHost(p.country)}/payment/request`, {
      method: 'POST',
      headers: { authorization: c.serverKey },
      json: {
        profile_id: profileId(c), tran_type: 'sale', tran_class: 'ecom', cart_id: p.id, cart_description: p.description,
        cart_currency: p.currency, cart_amount: Number(decimal(p.amount)), hide_shipping: true, return: p.returnUrl, callback: p.callbackUrl,
      },
    });
    if (!r.ok || !r.data.redirect_url) throw gatewayError(`PayTabs: ${r.data.message || r.status}`);
    return { reference: r.data.tran_ref, url: r.data.redirect_url };
  },
  async fetch(c, row) {
    const r = await http('PayTabs', `${paytabsHost(row.notes.country)}/payment/query`, { method: 'POST', headers: { authorization: c.serverKey }, json: { profile_id: profileId(c), tran_ref: row.reference } });
    if (!r.ok) throw gatewayError(`PayTabs: ${r.data.message || r.status}`);
    const status = r.data.payment_result?.response_status;
    const sale = r.data.cart_id === row.id && /^sale$/i.test(r.data.tran_type || '');
    return {
      // A = authorised; none, H (on hold) and P (pending) may still become paid
      state: status === 'A' && sale ? 'paid' : !status || ['H', 'P', 'A'].includes(status) ? 'open' : 'failed',
      paymentId: r.data.tran_ref, amount: minor(r.data.cart_amount), currency: r.data.cart_currency,
    };
  },
  // Opening a payment page takes no money; it is the only call that proves the keys can
  test: (c, info) => tryPage(paytabs, c, info),
};

const telr = {
  label: 'Telr',
  needs: { config: ['storeId'], secrets: ['authKey', 'apiKey'] },
  async create(c, p) {
    const r = await http('Telr', 'https://secure.telr.com/gateway/order.json', {
      method: 'POST',
      json: {
        method: 'create', store: Number(c.storeId), authkey: c.authKey, framed: 0,
        order: { cartid: p.id, test: p.environment === 'live' ? '0' : '1', amount: decimal(p.amount), currency: p.currency, description: p.description },
        return: { authorised: p.returnUrl, declined: p.returnUrl, cancelled: p.returnUrl },
      },
    });
    if (!r.data.order?.ref || !r.data.order?.url) throw gatewayError(`Telr: ${[r.data.error?.message, r.data.error?.note].filter(Boolean).join(' - ') || r.status}`);
    return { reference: r.data.order.ref, url: r.data.order.url };
  },
  async fetch(c, row) {
    const r = await http('Telr', `https://secure.telr.com/api/v1/orders/${encodeURIComponent(row.reference)}`, { headers: { Authorization: basic(c.storeId, c.apiKey) } });
    if (!r.ok) throw gatewayError(`Telr: ${r.data.reason || r.status}`);
    const paid = (r.data.payments || []).find((x) => x.status === 'A');
    return {
      state: r.data.status === 'PAID' && r.data.cartId === row.id ? 'paid' : ['CANCELLED', 'DECLINED'].includes(r.data.status) ? 'failed' : 'open',
      paymentId: paid?.reference || r.data.ref, amount: minor(r.data.amount?.value), currency: r.data.amount?.currency,
    };
  },
  test: (c, info) => tryPage(telr, c, info),
};

const tryPage = async (gateway, c, { environment, country, currency, baseUrl }) => {
  const id = require('crypto').randomUUID();
  const url = `${baseUrl}/health`;
  try {
    const { reference } = await gateway.create(c, { id, environment, country, currency, amount: 500, description: 'Connection test', returnUrl: url, callbackUrl: url });
    await gateway.fetch(c, { id, reference, environment, notes: { country } });
    return null;
  } catch (error) { return error.message; }
};

module.exports = { stripe, paypal, paytabs, telr };
