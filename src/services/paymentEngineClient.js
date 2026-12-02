import { auth } from '../firebase/config';

async function getAuthHeader() {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Silakan login terlebih dahulu untuk melanjutkan pembayaran.');
  }
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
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

  const orderRes = await fetch('/api/payment/engine-order-create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({
      sourceModule,
      productId,
      sourceRecordId: sourceRecordId || productId,
      quantity
    })
  });
  const orderJson = await orderRes.json().catch(() => ({}));
  if (!orderRes.ok || !orderJson.success || !orderJson.order?.orderId) {
    const err = new Error(orderJson.error || 'Gagal membuat order pembayaran di server.');
    err.code = orderJson.code || 'ORDER_CREATE_FAILED';
    throw err;
  }

  const orderId = orderJson.order.orderId;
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
    order: orderJson.order,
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
