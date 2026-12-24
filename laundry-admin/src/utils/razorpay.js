const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

const load = () => {
  if (window.Razorpay) return Promise.resolve();
  loading = loading || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.onload = resolve;
    s.onerror = () => { loading = null; s.remove(); reject(new Error('The payment page could not be opened. Check your internet connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
};

/** Opens Razorpay Checkout for an order. Resolves with the ids to verify, or null when it was closed without paying. */
export const payWithRazorpay = async ({ order, description, user }) => {
  await load();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: order.key, order_id: order.orderId, amount: order.amount, currency: order.currency,
      name: 'NClean POS', description, prefill: { name: user?.name || '', email: user?.email || '' }, theme: { color: '#00857A' },
      handler: (r) => resolve({ razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
};
