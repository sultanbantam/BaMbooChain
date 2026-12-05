import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  computeDuitkuCallbackSignature,
  computeDuitkuPopSignature,
  computeDuitkuStatusSignature,
  createDuitkuClient,
  resolveDuitkuConfig
} from '../api/payment/_duitku-client.js';
import {
  initiateDuitkuEngineCheckout,
  processDuitkuNotification
} from '../api/payment/_duitku-orchestration.js';
import {
  createEngineOrder,
  getEngineOrderStatus,
  listUserPaymentOrders,
  PAYMENT_STATES
} from '../api/payment/_payment-engine.js';

function createMemoryFirestore(initial = {}) {
  const store = new Map();
  for (const [col, docs] of Object.entries(initial)) {
    const colMap = new Map();
    for (const [id, data] of Object.entries(docs)) {
      colMap.set(id, structuredClone(data));
    }
    store.set(col, colMap);
  }
  const getCol = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };
  const makeRef = (colName, docId) => ({
    id: docId,
    path: `${colName}/${docId}`,
    async get() {
      const data = getCol(colName).get(docId);
      return { exists: data !== undefined, id: docId, data: () => (data === undefined ? undefined : structuredClone(data)) };
    },
    async set(data, opts) {
      const prev = opts?.merge ? (getCol(colName).get(docId) || {}) : {};
      getCol(colName).set(docId, structuredClone({ ...prev, ...data }));
    }
  });
  const makeQuery = (colName, filters = []) => ({
    where(field, op, value) {
      return makeQuery(colName, [...filters, { field, op, value }]);
    },
    limit(n) {
      return { ...makeQuery(colName, filters), _limit: n };
    },
    async get() {
      const docs = [];
      for (const [id, data] of getCol(colName).entries()) {
        const ok = filters.every((f) => f.op === '==' && data[f.field] === f.value);
        if (ok) docs.push({ id, exists: true, data: () => structuredClone(data) });
      }
      return { docs, empty: docs.length === 0, size: docs.length };
    }
  });
  return {
    _store: store,
    collection(colName) {
      return {
        doc: (id) => makeRef(colName, id),
        where: (field, op, value) => makeQuery(colName, [{ field, op, value }])
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts)
      };
      return fn(tx);
    }
  };
}

test('Duitku Config fails closed when disabled/unconfigured and blocks Production by default', () => {
  const disabled = resolveDuitkuConfig({});
  assert.equal(disabled.configured, false);
  assert.equal(disabled.errorCode, 'DUITKU_DISABLED');

  const liveBlocked = resolveDuitkuConfig({
    DUITKU_ENABLED: 'true',
    DUITKU_ENV: 'production',
    DUITKU_MERCHANT_CODE: 'D1234',
    DUITKU_API_KEY: 'secret-key'
  });
  assert.equal(liveBlocked.configured, false);
  assert.equal(liveBlocked.errorCode, 'DUITKU_LIVE_DISABLED');

  const sandboxOk = resolveDuitkuConfig({
    DUITKU_ENABLED: 'true',
    DUITKU_ENV: 'sandbox',
    DUITKU_MERCHANT_CODE: 'D1234',
    DUITKU_API_KEY: 'secret-key'
  });
  assert.equal(sandboxOk.configured, true);
  assert.equal(sandboxOk.environment, 'sandbox');
});

test('Duitku signature verification enforces official SHA256 POP & MD5 callback/status formulas', () => {
  const merchantCode = 'DS12345';
  const apiKey = 'test_api_key_123';
  const ts = '1796300000000';
  assert.equal(
    computeDuitkuPopSignature({ merchantCode, timestampMs: ts, apiKey }),
    createHash('sha256').update(`${merchantCode}${ts}${apiKey}`).digest('hex')
  );
  assert.equal(
    computeDuitkuStatusSignature({ merchantCode, merchantOrderId: 'pay_1', apiKey }),
    createHash('md5').update(`${merchantCode}pay_1${apiKey}`).digest('hex')
  );

  const client = createDuitkuClient({
    env: {
      DUITKU_ENABLED: 'true',
      DUITKU_ENV: 'sandbox',
      DUITKU_MERCHANT_CODE: merchantCode,
      DUITKU_API_KEY: apiKey
    }
  });
  const validSig = computeDuitkuCallbackSignature({
    merchantCode,
    amount: '100000',
    merchantOrderId: 'pay_1',
    apiKey
  });
  assert.equal(client.verifyCallbackSignature({ merchantCode, amount: '100000', merchantOrderId: 'pay_1', signature: validSig }), true);
  assert.equal(client.verifyCallbackSignature({ merchantCode, amount: '99999', merchantOrderId: 'pay_1', signature: validSig }), false);
  assert.equal(client.verifyCallbackSignature({ merchantCode, amount: '100000', merchantOrderId: 'pay_1', signature: 'bad' }), false);
});

test('Duitku Sandbox E2E: checkout, callback validation, amount tampering, idempotency & fulfillment once', async () => {
  const merchantCode = 'DS99999';
  const apiKey = 'sandbox_duitku_key_xyz';
  const db = createMemoryFirestore({
    marketplace_products: {
      ysnj_bambu_1: { name: 'Bambu Laminasi YSNJ', priceIdr: 100000, isActive: true }
    },
    academy_courses: {
      course_1: { title: 'Academy Bambu', priceIdr: 500000, isPaid: true }
    }
  });

  const actor = { uid: 'buyer_uid_1', email: 'buyer@bamboochain.id', displayName: 'Buyer Satu', isAdmin: false };
  const order = await createEngineOrder({
    db,
    actor,
    body: { sourceModule: 'academy', productId: 'course_1', quantity: 1 }
  });
  assert.equal(order.totalIdr, 500000);

  let statusInquiryCode = '01';
  const duitkuClient = createDuitkuClient({
    env: {
      DUITKU_ENABLED: 'true',
      DUITKU_ENV: 'sandbox',
      DUITKU_MERCHANT_CODE: merchantCode,
      DUITKU_API_KEY: apiKey
    },
    clock: () => 1796300000000,
    fetchImpl: async (url, init) => {
      if (url === 'https://api-sandbox.duitku.com/api/merchant/createInvoice') {
        assert.equal(init.headers['x-duitku-merchantcode'], merchantCode);
        assert.ok(init.headers['x-duitku-signature']);
        const body = JSON.parse(init.body);
        assert.equal(body.paymentAmount, 500000);
        assert.equal(body.merchantOrderId, order.orderId);
        assert.equal(body.callbackUrl, 'https://preview.bamboochain.id/api/payment/duitku-notification');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            merchantCode,
            reference: 'DS99999261205001',
            paymentUrl: 'https://sandbox.duitku.com/topup/topupdirectv2.aspx?ref=DS99999261205001',
            statusCode: '00'
          })
        };
      }
      if (url === 'https://sandbox.duitku.com/webapi/api/merchant/transactionStatus') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            merchantOrderId: order.orderId,
            reference: 'DS99999261205001',
            amount: '500000',
            statusCode: statusInquiryCode,
            statusMessage: statusInquiryCode === '00' ? 'SUCCESS' : 'PROCESS'
          })
        };
      }
      throw new Error(`Unexpected Duitku URL: ${url}`);
    }
  });

  const checkout = await initiateDuitkuEngineCheckout({
    db,
    actor,
    orderId: order.orderId,
    idempotencyKey: 'dk-idem-1',
    duitkuClient,
    origin: 'https://preview.bamboochain.id',
    returnPath: '/#/bamboochain/marketplace'
  });
  assert.equal(checkout.provider, 'duitku');
  assert.equal(checkout.reference, 'DS99999261205001');
  assert.match(checkout.redirectUrl, /^https:\/\/sandbox\.duitku\.com/);

  // Idempotent checkout replay returns same reference/redirectUrl
  const replay = await initiateDuitkuEngineCheckout({
    db,
    actor,
    orderId: order.orderId,
    idempotencyKey: 'dk-idem-1',
    duitkuClient,
    origin: 'https://preview.bamboochain.id',
    returnPath: '/#/bamboochain/marketplace'
  });
  assert.equal(replay.redirectUrl, checkout.redirectUrl);

  // Reject invalid signature
  await assert.rejects(
    () => processDuitkuNotification({
      db,
      body: { merchantCode, amount: '500000', merchantOrderId: order.orderId, resultCode: '00', reference: 'DS99999261205001', signature: 'invalid' },
      duitkuClient
    }),
    (e) => e.statusCode === 401 && e.code === 'INVALID_DUITKU_SIGNATURE'
  );

  // Reject amount tampering even with valid signature for tampered amount
  const tamperedSig = computeDuitkuCallbackSignature({ merchantCode, amount: '1000', merchantOrderId: order.orderId, apiKey });
  await assert.rejects(
    () => processDuitkuNotification({
      db,
      body: { merchantCode, amount: '1000', merchantOrderId: order.orderId, resultCode: '00', reference: 'DS99999261205001', signature: tamperedSig },
      duitkuClient
    }),
    (e) => e.statusCode === 409 && e.code === 'DUITKU_AMOUNT_MISMATCH'
  );

  // Unknown merchantOrderId is handled safely without throwing
  const unknownSig = computeDuitkuCallbackSignature({ merchantCode, amount: '500000', merchantOrderId: 'nonexistent_ord', apiKey });
  const unknownRes = await processDuitkuNotification({
    db,
    body: { merchantCode, amount: '500000', merchantOrderId: 'nonexistent_ord', resultCode: '00', reference: 'REF-UNKNOWN', signature: unknownSig },
    duitkuClient
  });
  assert.equal(unknownRes.outcome, 'order_not_found');

  // Pending callback (resultCode '01') does not mark PAID or fulfill
  const pendingSig = computeDuitkuCallbackSignature({ merchantCode, amount: '500000', merchantOrderId: order.orderId, apiKey });
  const pendingRes = await processDuitkuNotification({
    db,
    body: { merchantCode, amount: '500000', merchantOrderId: order.orderId, resultCode: '01', reference: 'DS99999261205001', paymentCode: 'BC', signature: pendingSig },
    duitkuClient
  });
  assert.equal(pendingRes.paymentStatus, PAYMENT_STATES.PENDING);
  assert.equal(pendingRes.fulfillmentStatus, 'pending');

  // Success callback (resultCode '00') marks PAID & fulfills once
  statusInquiryCode = '00';
  const okSig = computeDuitkuCallbackSignature({ merchantCode, amount: '500000', merchantOrderId: order.orderId, apiKey });
  const cb1 = await processDuitkuNotification({
    db,
    body: { merchantCode, amount: '500000', merchantOrderId: order.orderId, resultCode: '00', reference: 'DS99999261205001', paymentCode: 'BC', signature: okSig },
    duitkuClient
  });
  assert.equal(cb1.outcome, 'processed');
  assert.equal(cb1.paymentStatus, PAYMENT_STATES.PAID);
  assert.equal(cb1.fulfillmentStatus, 'fulfilled');

  // Duplicate callback is idempotent & does not duplicate fulfillment
  const cb2 = await processDuitkuNotification({
    db,
    body: { merchantCode, amount: '500000', merchantOrderId: order.orderId, resultCode: '00', reference: 'DS99999261205001', paymentCode: 'BC', signature: okSig },
    duitkuClient
  });
  assert.equal(cb2.outcome, 'duplicate');
  assert.equal(db._store.get('academy_enrollments').size, 1);

  // Payment history & status check reflect PAID + duitkuReference
  const status = await getEngineOrderStatus({ db, actor, orderId: order.orderId, duitkuClient });
  assert.equal(status.paymentStatus, PAYMENT_STATES.PAID);

  const history = await listUserPaymentOrders({ db, actor });
  assert.equal(history.length, 1);
  assert.equal(history[0].provider, 'duitku');
  assert.equal(history[0].duitkuReference, 'DS99999261205001');
});

test('Router supports form-urlencoded duitku-notification & UI integrates Duitku payment option', () => {
  const routerSrc = fs.readFileSync('api/payment/[action].js', 'utf8');
  assert.match(routerSrc, /rawAction === 'duitku-notification'/);
  assert.match(routerSrc, /application\/x-www-form-urlencoded/);
  assert.match(routerSrc, /res\.status\(200\)\.end\('OK'\)/);
  assert.match(routerSrc, /engine-duitku-checkout/);

  const marketSrc = fs.readFileSync('src/pages/bamboochain/MarketplacePage.jsx', 'utf8');
  assert.match(marketSrc, /Duitku — Indonesia Payment/);
  assert.match(marketSrc, /if \(paymentMethod === 'duitku'\)/);
  assert.match(marketSrc, /startEngineDuitkuCheckout/);

  const histSrc = fs.readFileSync('src/components/PaymentHistoryPanel.jsx', 'utf8');
  assert.match(histSrc, /Duitku Ref:/);
});

test('Biteship shipping fails closed when BITESHIP_API_KEY is missing and createEngineOrder validates server shipping + stock', async () => {
  const { resolveBiteshipConfig, fetchBiteshipRates, validateIndonesianPostalCode } = await import('../api/shipping/_biteship.js');
  const unconfigured = resolveBiteshipConfig({});
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.errorCode, 'BITESHIP_NOT_CONFIGURED');

  await assert.rejects(
    () => fetchBiteshipRates({ apiKey: null, destinationPostalCode: '12110', items: [] }),
    (e) => e.statusCode === 503 && e.code === 'BITESHIP_NOT_CONFIGURED'
  );
  assert.equal(validateIndonesianPostalCode('12110'), '12110');
  assert.equal(validateIndonesianPostalCode('abc'), null);

  const db = createMemoryFirestore({
    marketplace_products: {
      ysnj_prod_1: { name: 'Bambu Petung', priceIdr: 100000, stock: 5, weightGrams: 1500, isActive: true }
    }
  });
  const actor = { uid: 'buyer_ship_1', email: 'buyer@bamboochain.id', isAdmin: false };

  // Rejects insufficient stock
  await assert.rejects(
    () => createEngineOrder({
      db,
      actor,
      body: { sourceModule: 'marketplace', productId: 'ysnj_prod_1', quantity: 10, items: [{ productId: 'ysnj_prod_1', quantity: 10 }] }
    }),
    (e) => e.statusCode === 409 && e.code === 'INSUFFICIENT_STOCK'
  );

  // Computes subtotal + server-verified Biteship shipping cost
  const orderWithShip = await createEngineOrder({
    db,
    actor,
    biteshipConfig: { configured: true, apiKey: 'test_biteship_key', originPostalCode: '42111' },
    biteshipRatesFn: async () => ({
      success: true,
      pricing: [{ id: 'jne_reg', courier_code: 'jne', courier_service_code: 'reg', price: 18000 }]
    }),
    body: {
      sourceModule: 'marketplace',
      productId: 'ysnj_prod_1',
      quantity: 2,
      items: [{ productId: 'ysnj_prod_1', quantity: 2 }],
      shippingMethod: 'jne_reg',
      shippingAddress: { recipientName: 'Budi', address: 'Jl. Bambu 1', city: 'Jakarta', postalCode: '12110' }
    }
  });
  assert.equal(orderWithShip.subtotalIdr, 200000);
  assert.equal(orderWithShip.shippingCostIdr, 18000);
  assert.equal(orderWithShip.totalIdr, 218000);
  assert.equal(orderWithShip.shippingMethod, 'jne_reg');

  // MarketplacePage removes simulated frontend BMC/bambuPAY options
  const marketSrc = fs.readFileSync('src/pages/bamboochain/MarketplacePage.jsx', 'utf8');
  assert.doesNotMatch(marketSrc, /Simulasi Web3/);
  assert.doesNotMatch(marketSrc, /Simulasi bambuPAY/);
  assert.match(marketSrc, /startEngineMidtransCheckout/);
});
