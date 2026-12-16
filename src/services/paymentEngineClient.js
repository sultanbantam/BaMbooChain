import { auth } from '../firebase/config';

async function getAuthHeader() {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Silakan login terlebih dahulu untuk melanjutkan pembayaran.');
  }
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function createEngineOrder({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  items = null,
  shippingMethod = 'pickup',
  shippingAddress = null
}) {
  const authHeaders = await getAuthHeader();
  const orderRes = await fetch('/api/payment/engine-order-create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({
      sourceModule,
      productId,
      sourceRecordId: sourceRecordId || productId,
      quantity,
      ...(Array.isArray(items) && items.length > 0 ? { items } : {}),
      ...(shippingMethod ? { shippingMethod } : {}),
      ...(shippingAddress ? { shippingAddress } : {})
    })
  });
  const orderJson = await orderRes.json().catch(() => ({}));
  if (!orderRes.ok || !orderJson.success || !orderJson.order?.orderId) {
    const err = new Error(orderJson.error || 'Gagal membuat order pembayaran di server.');
    err.code = orderJson.code || 'ORDER_CREATE_FAILED';
    throw err;
  }
  return orderJson.order;
}

export async function requestEngineFxQuote({ orderId = null } = {}) {
  const authHeaders = await getAuthHeader();
  const res = await fetch('/api/payment/engine-fx-quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(orderId ? { orderId } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data.error || 'Gagal mengambil kurs USD/IDR terkini.');
    err.code = data.code || 'FX_QUOTE_FAILED';
    throw err;
  }
  return data.quote || data.rateInfo;
}

export async function startEnginePayPalCheckout({ orderId, quoteId, returnPath = '/' }) {
  const authHeaders = await getAuthHeader();
  const idempotencyKey = `pp_${orderId}_${Date.now()}`;
  const res = await fetch('/api/payment/engine-paypal-checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...authHeaders
    },
    body: JSON.stringify({ orderId, quoteId, returnPath })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.redirectUrl) {
    const err = new Error(data.error || 'Gagal membuat sesi pembayaran PayPal.');
    err.code = data.code || 'PAYPAL_CHECKOUT_FAILED';
    throw err;
  }
  return data;
}

export async function captureEnginePayPalOrder({ orderId, paypalOrderId = null }) {
  const authHeaders = await getAuthHeader();
  const res = await fetch('/api/payment/engine-paypal-capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({ orderId, ...(paypalOrderId ? { paypalOrderId } : {}) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data.error || 'Gagal memverifikasi capture pembayaran PayPal.');
    err.code = data.code || 'PAYPAL_CAPTURE_FAILED';
    throw err;
  }
  return data;
}

/**
 * Creates a server-validated order and initiates a DOKU Checkout session
 * via the Central BaMbooChain Payment Engine.
 */
export async function startEngineDokuCheckout({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  returnPath = '/'
}) {
  const authHeaders = await getAuthHeader();
  const order = await createEngineOrder({ sourceModule, productId, sourceRecordId, quantity });
  const orderId = order.orderId;
  const idempotencyKey = `eng_${orderId}_${Date.now()}`;
  const chkRes = await fetch('/api/payment/engine-checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...authHeaders
    },
    body: JSON.stringify({ orderId, returnPath })
  });
  const chkJson = await chkRes.json().catch(() => ({}));
  if (!chkRes.ok || !chkJson.success || !chkJson.redirectUrl) {
    const err = new Error(chkJson.error || 'Gagal memulai sesi DOKU Checkout.');
    err.code = chkJson.code || 'CHECKOUT_FAILED';
    throw err;
  }

  return {
    order,
    checkout: chkJson
  };
}

export async function fetchEngineOrderStatus(orderId) {
  const authHeaders = await getAuthHeader();
  const res = await fetch(`/api/payment/engine-status?orderId=${encodeURIComponent(orderId)}`, {
    headers: authHeaders
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Gagal memeriksa status pembayaran.');
  }
  return data;
}

export async function fetchAvailablePaymentChannels() {
  const res = await fetch('/api/payment/engine-channels', {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    return {
      environment: 'unconfigured',
      checkoutAvailable: false,
      activeChannels: [],
      unavailableChannels: [],
      message: 'Pembayaran DOKU belum tersedia: kanal pembayaran sedang dalam proses aktivasi.'
    };
  }
  return data;
}

export async function fetchUserPaymentOrders(limit = 30) {
  const authHeaders = await getAuthHeader();
  const res = await fetch(`/api/payment/engine-orders?limit=${encodeURIComponent(limit)}`, {
    headers: authHeaders
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Gagal memuat riwayat transaksi.');
  }
  return data.orders || [];
}

export async function startEngineDuitkuCheckout({ orderId, returnPath = '/', paymentMethod = '' }) {
  const authHeaders = await getAuthHeader();
  const idempotencyKey = `dk_${orderId}_${Date.now()}`;
  const res = await fetch('/api/payment/engine-duitku-checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...authHeaders
    },
    body: JSON.stringify({ orderId, returnPath, ...(paymentMethod ? { paymentMethod } : {}) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.redirectUrl) {
    const err = new Error(data.error || 'Gagal membuat sesi pembayaran Duitku.');
    err.code = data.code || 'DUITKU_CHECKOUT_FAILED';
    throw err;
  }
  return data;
}

export async function startEngineIpaymuCheckout({ orderId, returnPath = '/' }) {
  const authHeaders = await getAuthHeader();
  const idempotencyKey = `ipm_${orderId}_${Date.now()}`;
  const res = await fetch('/api/payment/engine-ipaymu-checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...authHeaders
    },
    body: JSON.stringify({ orderId, returnPath })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.redirectUrl) {
    const err = new Error(data.error || 'Gagal membuat sesi pembayaran iPaymu.');
    err.code = data.code || 'IPAYMU_CHECKOUT_FAILED';
    throw err;
  }
  return data;
}

export async function startDirectIpaymuCheckout({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  returnPath = '/'
}) {
  const order = await createEngineOrder({ sourceModule, productId, sourceRecordId, quantity });
  const checkout = await startEngineIpaymuCheckout({ orderId: order.orderId, returnPath });
  return { order, checkout };
}

export async function startEngineMidtransCheckout({ orderId }) {
  const authHeaders = await getAuthHeader();
  const res = await fetch('/api/payment/engine-midtrans-checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders
    },
    body: JSON.stringify({ orderId })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.redirectUrl) {
    const err = new Error(data.error || 'Gagal membuat sesi pembayaran Midtrans.');
    err.code = data.code || 'MIDTRANS_CHECKOUT_FAILED';
    throw err;
  }
  return data;
}

export async function startDirectMidtransCheckout({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1
}) {
  const order = await createEngineOrder({ sourceModule, productId, sourceRecordId, quantity });
  const checkout = await startEngineMidtransCheckout({ orderId: order.orderId });
  return { order, checkout };
}

export async function fetchEngineShipmentTracking({ orderId }) {
  const authHeaders = await getAuthHeader();
  const res = await fetch(`/api/payment/engine-shipment-track?orderId=${encodeURIComponent(orderId)}`, {
    headers: authHeaders
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Gagal mengambil status pengiriman.');
  }
  return data;
}
