import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  clearFxCache,
  createPayPalFxQuote,
  getLatestUsdIdrRate,
  roundUsdHalfUp
} from '../api/payment/_fx-service.js';
import {
  createPayPalClient,
  resolvePayPalConfig
} from '../api/payment/_paypal-client.js';
import {
  createEngineOrder,
  getEngineOrderStatus,
  listUserPaymentOrders,
  PAYMENT_STATES
} from '../api/payment/_payment-engine.js';
import {
  capturePayPalEngineOrder,
  initiatePayPalEngineCheckout,
  processPayPalWebhook,
  refundPayPalEngineOrder,
  saveFxQuoteForOrder
} from '../api/payment/_paypal-orchestration.js';

function createMemoryFirestore(initial = {}) {
  const store = new Map();
  for (const [col, docs] of Object.entries(initial)) {
    const colMap = new Map();
    for (const [id, data] of Object.entries(docs)) {
      colMap.set(id, structuredClone(data));
    }
    store.set(col, colMap);
  }
  const ensureCol = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };
  const makeRef = (colName, id) => ({
    id,
    _colName: colName,
    async get() {
      const data = ensureCol(colName).get(id);
      return { exists: data !== undefined, id, data: () => (data === undefined ? undefined : structuredClone(data)) };
    },
    async set(data, opts = {}) {
      const prev = opts.merge && ensureCol(colName).has(id) ? ensureCol(colName).get(id) : {};
      ensureCol(colName).set(id, { ...prev, ...structuredClone(data) });
    }
  });
  return {
    collection(colName) {
      return {
        doc(id) { return makeRef(colName, id); },
        where(field, op, value) {
          return {
            limit(n) {
              return {
                async get() {
                  const docs = [];
                  for (const [id, data] of ensureCol(colName).entries()) {
                    if (op === '==' && data?.[field] === value) {
                      docs.push({ id, exists: true, data: () => structuredClone(data) });
                    }
                    if (docs.length >= n) break;
                  }
                  return { docs, empty: docs.length === 0, size: docs.length };
                }
              };
            }
          };
        }
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) { return ref.get(); },
        set(ref, data, opts) { return ref.set(data, opts); }
      };
      return fn(tx);
    }
  };
}

test('FX Service: fresh retrieval, cache expiration, fallback, staleness, deviation, and rounding', async () => {
  clearFxCache();
  const now = new Date('2026-12-04T00:00:00.000Z');
  let primaryCalls = 0;

  const rate1 = await getLatestUsdIdrRate({
    env: { FX_PRIMARY_PROVIDER: 'open_er_api', FX_SECONDARY_PROVIDER: 'frankfurter', FX_REFRESH_INTERVAL_SECONDS: '300' },
    clock: () => now,
    fetchImpl: async (url) => {
      if (String(url).includes('open.er-api.com')) {
        primaryCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ result: 'success', time_last_update_unix: Math.floor(now.getTime() / 1000) - 60, rates: { IDR: 16000 } })
        };
      }
      throw new Error('Unexpected call');
    }
  });
  assert.equal(rate1.rate, 16000);
  assert.equal(rate1.fxProvider, 'open_er_api');

  // Within cache TTL -> reused without calling primary again
  await getLatestUsdIdrRate({
    env: { FX_PRIMARY_PROVIDER: 'open_er_api', FX_REFRESH_INTERVAL_SECONDS: '300' },
    clock: () => new Date(now.getTime() + 60_000),
    fetchImpl: async () => { throw new Error('Should use cache'); }
  });
  assert.equal(primaryCalls, 1);

  // Cache expired + primary fails -> secondary fallback (frankfurter)
  const fallbackRate = await getLatestUsdIdrRate({
    env: { FX_PRIMARY_PROVIDER: 'open_er_api', FX_SECONDARY_PROVIDER: 'frankfurter', FX_REFRESH_INTERVAL_SECONDS: '300', FX_MAX_STALENESS_SECONDS: '86400' },
    clock: () => new Date(now.getTime() + 400_000),
    fetchImpl: async (url) => {
      if (String(url).includes('open.er-api.com')) return { ok: false, status: 503, json: async () => null };
      return { ok: true, status: 200, json: async () => ({ date: '2026-12-03', rates: { IDR: 16100 } }) };
    }
  });
  assert.equal(fallbackRate.fxProvider, 'frankfurter');
  assert.equal(fallbackRate.rate, 16100);

  // Stale rate rejection
  clearFxCache();
  await assert.rejects(
    () => getLatestUsdIdrRate({
      env: { FX_PRIMARY_PROVIDER: 'open_er_api', FX_SECONDARY_PROVIDER: 'open_er_api', FX_MAX_STALENESS_SECONDS: '3600' },
      clock: () => now,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ result: 'success', time_last_update_unix: Math.floor(now.getTime() / 1000) - 7200, rates: { IDR: 16000 } })
      })
    }),
    (err) => err.code === 'FX_RATE_STALE'
  );

  // Abnormal rate deviation rejection (>10% from referenceRate)
  clearFxCache();
  await assert.rejects(
    () => getLatestUsdIdrRate({
      env: { FX_PRIMARY_PROVIDER: 'open_er_api', FX_MAX_RATE_DEVIATION_PERCENT: '10' },
      referenceRate: 16000,
      clock: () => now,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ result: 'success', time_last_update_unix: Math.floor(now.getTime() / 1000), rates: { IDR: 25000 } })
      })
    }),
    (err) => err.code === 'FX_ABNORMAL_RATE_DEVIATION'
  );

  // Rounding precision
  const rounded = roundUsdHalfUp(1000000, 16000);
  assert.equal(rounded.usdAmountString, '62.50');
  assert.equal(rounded.roundingPolicy, 'HALF_UP_2DP');
});

test('PayPal Config isolates Sandbox vs Live and disables Live by default', () => {
  assert.equal(resolvePayPalConfig({}).errorCode, 'PAYPAL_DISABLED');
  assert.equal(
    resolvePayPalConfig({ PAYPAL_ENABLED: 'true', PAYPAL_ENV: 'live', PAYPAL_LIVE_CLIENT_ID: 'L1', PAYPAL_LIVE_CLIENT_SECRET: 'S1' }).errorCode,
    'PAYPAL_LIVE_DISABLED_BY_DEFAULT'
  );
  const sbx = resolvePayPalConfig({
    PAYPAL_ENABLED: 'true',
    PAYPAL_ENV: 'sandbox',
    PAYPAL_SANDBOX_CLIENT_ID: 'SBX-ID',
    PAYPAL_SANDBOX_CLIENT_SECRET: 'SBX-SEC'
  });
  assert.equal(sbx.configured, true);
  assert.equal(sbx.baseUrl, 'https://api-m.sandbox.paypal.com');
});

test('PayPal E2E: FX quote, immutable snapshot, OAuth, order, capture, fulfillment 1x, webhook, refund, & history', async () => {
  clearFxCache();
  const now = new Date('2026-12-04T00:00:00.000Z');
  const db = createMemoryFirestore({
    payment_products: {
      '0UPyJYSQGsHiUAgTbHRp': { productId: '0UPyJYSQGsHiUAgTbHRp', moduleCode: 'academy', name: 'Bambu Salah Bentuk', priceIdr: 500000, currency: 'IDR', isActive: true }
    }
  });

  const actor = { uid: 'u_intl_1', email: 'intl@test.id' };
  const adminActor = { uid: 'admin_1', isAdmin: true };
  const order = await createEngineOrder({
    db,
    actor,
    body: { sourceModule: 'academy', productId: '0UPyJYSQGsHiUAgTbHRp', quantity: 1 },
    clock: () => now
  });
  assert.equal(order.totalIdr, 500000);

  // 1. FX Quote (500,000 / 16,000 = $31.25)
  const quote = await createPayPalFxQuote({
    idrAmount: order.totalIdr,
    clock: () => now,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ result: 'success', time_last_update_unix: Math.floor(now.getTime() / 1000) - 30, rates: { IDR: 16000 } })
    })
  });
  await saveFxQuoteForOrder({ db, actor, orderId: order.orderId, quote, clock: () => now });

  // 2. Expired FX quote is rejected
  await assert.rejects(
    () => initiatePayPalEngineCheckout({
      db,
      actor,
      orderId: order.orderId,
      quoteId: quote.quoteId,
      idempotencyKey: 'pp-exp-001',
      paypalClient: createPayPalClient({
        PAYPAL_ENABLED: 'true',
        PAYPAL_ENV: 'sandbox',
        PAYPAL_SANDBOX_CLIENT_ID: 'SBX-ID',
        PAYPAL_SANDBOX_CLIENT_SECRET: 'SBX-SEC',
        PAYPAL_WEBHOOK_ID: 'WH-1'
      }),
      clock: () => new Date(now.getTime() + 600_000)
    }),
    (err) => err.code === 'FX_QUOTE_EXPIRED'
  );

  // 3. Valid PayPal checkout with mock PayPal API
  let webhookSigValid = true;
  let captureStatus = 'COMPLETED';
  const paypalClient = createPayPalClient({
    PAYPAL_ENABLED: 'true',
    PAYPAL_ENV: 'sandbox',
    PAYPAL_SANDBOX_CLIENT_ID: 'SBX-ID',
    PAYPAL_SANDBOX_CLIENT_SECRET: 'SBX-SEC',
    PAYPAL_WEBHOOK_ID: 'WH-1',
    fetchImpl: async (url, opts) => {
      const u = String(url);
      if (u.endsWith('/v1/oauth2/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'tok-sbx-1', expires_in: 3600 }) };
      }
      if (u.endsWith('/v2/checkout/orders')) {
        const body = JSON.parse(opts.body);
        assert.equal(body.intent, 'CAPTURE');
        assert.equal(body.purchase_units[0].amount.currency_code, 'USD');
        assert.equal(body.purchase_units[0].amount.value, '31.25');
        return {
          ok: true,
          status: 201,
          json: async () => ({
            id: 'PP-ORD-1001',
            status: 'PAYER_ACTION_REQUIRED',
            links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=PP-ORD-1001' }]
          })
        };
      }
      if (u.endsWith('/v2/checkout/orders/PP-ORD-1001/capture')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            id: 'PP-ORD-1001',
            status: captureStatus,
            purchase_units: [{
              custom_id: order.orderId,
              payee: { merchant_id: 'MERCH-SBX-1' },
              payments: {
                captures: [{
                  id: 'PP-CAP-9001',
                  status: captureStatus,
                  amount: { currency_code: 'USD', value: '31.25' },
                  create_time: '2026-12-04T00:01:00.000Z'
                }]
              }
            }]
          })
        };
      }
      if (u.endsWith('/v1/notifications/verify-webhook-signature')) {
        return { ok: true, status: 200, json: async () => ({ verification_status: webhookSigValid ? 'SUCCESS' : 'FAILURE' }) };
      }
      if (u.endsWith('/v2/payments/captures/PP-CAP-9001/refund')) {
        return { ok: true, status: 201, json: async () => ({ id: 'PP-REF-5001', status: 'COMPLETED' }) };
      }
      throw new Error(`Unexpected PayPal fetch: ${u}`);
    }
  });

  const chk = await initiatePayPalEngineCheckout({
    db,
    actor,
    orderId: order.orderId,
    quoteId: quote.quoteId,
    idempotencyKey: 'pp-idem-1001',
    paypalClient,
    origin: 'https://preview.bamboochain.id',
    returnPath: '/bamboochain/academy',
    clock: () => now
  });
  assert.equal(chk.paypalOrderId, 'PP-ORD-1001');
  assert.equal(chk.fxSnapshot.usdAmountString, '31.25');

  // 4. Capture & exactly-once fulfillment
  const cap = await capturePayPalEngineOrder({
    db,
    actor,
    orderId: order.orderId,
    paypalOrderId: 'PP-ORD-1001',
    paypalClient,
    expectedMerchantId: 'MERCH-SBX-1',
    clock: () => now
  });
  assert.equal(cap.paymentStatus, PAYMENT_STATES.PAID);
  assert.equal(cap.fulfillmentStatus, 'fulfilled');
  assert.equal(cap.paypalCaptureId, 'PP-CAP-9001');

  const enrollId = `acad_${createHash('sha256').update(`${actor.uid}:0UPyJYSQGsHiUAgTbHRp`).digest('hex')}`;
  const enrollSnap = await db.collection('academy_enrollments').doc(enrollId).get();
  assert.equal(enrollSnap.exists, true);
  assert.equal(enrollSnap.data().accessState, 'active');

  // 5. Webhook invalid signature rejected, valid webhook deduplicated
  webhookSigValid = false;
  await assert.rejects(
    () => processPayPalWebhook({
      db,
      headers: { 'paypal-transmission-id': 'tx1', 'paypal-transmission-time': 't', 'paypal-cert-url': 'u', 'paypal-auth-algo': 'a', 'paypal-transmission-sig': 'bad' },
      body: { id: 'EVT-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'PP-CAP-9001', custom_id: order.orderId, amount: { currency_code: 'USD', value: '31.25' } } },
      paypalClient
    }),
    (err) => err.statusCode === 401 && err.code === 'INVALID_PAYPAL_WEBHOOK'
  );

  webhookSigValid = true;
  const whHeaders = { 'paypal-transmission-id': 'tx1', 'paypal-transmission-time': 't', 'paypal-cert-url': 'u', 'paypal-auth-algo': 'a', 'paypal-transmission-sig': 'good' };
  const whBody = { id: 'EVT-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'PP-CAP-9001', custom_id: order.orderId, amount: { currency_code: 'USD', value: '31.25' } } };
  const wh1 = await processPayPalWebhook({ db, headers: whHeaders, body: whBody, paypalClient });
  assert.equal(wh1.outcome, 'processed');
  const wh2 = await processPayPalWebhook({ db, headers: whHeaders, body: whBody, paypalClient });
  assert.equal(wh2.outcome, 'duplicate');

  // 6. Payment History includes PayPal + FX details
  const history = await listUserPaymentOrders({ db, actor });
  assert.equal(history.length, 1);
  assert.equal(history[0].provider, 'paypal');
  assert.equal(history[0].paypalOrderId, 'PP-ORD-1001');
  assert.equal(history[0].paypalCaptureId, 'PP-CAP-9001');
  assert.equal(history[0].fxSnapshot.usdAmountString, '31.25');

  // 7. Refund (non-admin blocked, admin succeeds)
  await assert.rejects(
    () => refundPayPalEngineOrder({ db, actor, orderId: order.orderId, paypalClient }),
    (err) => err.statusCode === 403 && err.code === 'ADMIN_REQUIRED'
  );
  const refRes = await refundPayPalEngineOrder({ db, actor: adminActor, orderId: order.orderId, paypalClient });
  assert.equal(refRes.paymentStatus, PAYMENT_STATES.REFUNDED);
  assert.equal(refRes.refundId, 'PP-REF-5001');

  // 8. Status check reflects REFUNDED
  const statusRes = await getEngineOrderStatus({ db, actor, orderId: order.orderId, paypalClient });
  assert.equal(statusRes.paymentStatus, PAYMENT_STATES.REFUNDED);
  assert.equal(statusRes.refundStatus, 'refunded');
});

test('Marketplace engine order creation binds userId, isolates user history, and integrates PaymentHistoryPanel', async () => {
  const db = createMemoryFirestore({
    marketplace_products: {
      prod_bambu_1: {
        name: 'Bibit Bambu Kurasi',
        priceIdr: 150000,
        isActive: true
      }
    }
  });

  await assert.rejects(
    () => createEngineOrder({ db, actor: null, body: { sourceModule: 'marketplace', productId: 'prod_bambu_1', quantity: 1 } }),
    (err) => err.statusCode === 401 && err.code === 'UNAUTHENTICATED'
  );

  const actorA = { uid: 'uid-real-buyer-A', email: 'a@example.com', isAdmin: false };
  const actorB = { uid: 'uid-real-buyer-B', email: 'b@example.com', isAdmin: false };

  const orderA = await createEngineOrder({
    db,
    actor: actorA,
    body: {
      sourceModule: 'marketplace',
      productId: 'prod_bambu_1',
      quantity: 2,
      items: [{ productId: 'prod_bambu_1', quantity: 2 }]
    }
  });
  assert.equal(orderA.userId, 'uid-real-buyer-A');
  assert.equal(orderA.totalIdr, 300000);
  assert.equal(orderA.sourceModule, 'marketplace');

  const histA = await listUserPaymentOrders({ db, actor: actorA });
  const histB = await listUserPaymentOrders({ db, actor: actorB });
  assert.equal(histA.length, 1);
  assert.equal(histA[0].orderId, orderA.orderId);
  assert.equal(histB.length, 0);

  const fs = await import('fs');
  const marketSrc = fs.readFileSync('src/pages/bamboochain/MarketplacePage.jsx', 'utf8');
  assert.match(marketSrc, /<PaymentHistoryPanel[\s\S]*sourceModule="marketplace"/);
  assert.match(marketSrc, /excludeOrderIds=/);
  assert.match(marketSrc, /if \(paymentMethod === 'paypal'\)/);
  assert.match(marketSrc, /<PayPalCheckoutModal/);
});
