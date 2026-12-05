import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDokuSignature,
  createDokuClient,
  formatDokuTimestamp
} from '../api/payment/_doku-client.js';
import { processDokuNotification } from '../api/payment/_doku-orchestration.js';
import {
  createEngineOrder,
  getEngineOrderStatus,
  initiateEngineCheckout,
  isValidEngineTransition,
  listUserPaymentOrders,
  PAYMENT_STATES
} from '../api/payment/_payment-engine.js';
import { enforcePaymentRateLimit, extractClientIp } from '../api/payment/[action].js';
import { createInMemoryRateLimiter } from '../api/_utils/aiProxy.js';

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
    async set(data) {
      ensureCol(colName).set(id, structuredClone(data));
    }
  });
  return {
    _store: store,
    collection: (name) => ({
      doc: (id) => makeRef(name, id),
      where: (field, op, val) => ({
        limit: (n) => ({
          async get() {
            const docs = [];
            for (const [id, d] of ensureCol(name).entries()) {
              if (op === '==' && d[field] === val) {
                docs.push({ id, data: () => structuredClone(d) });
              }
            }
            return { docs: docs.slice(0, n) };
          }
        })
      })
    }),
    async runTransaction(fn) {
      const staged = [];
      const tx = {
        async get(ref) {
          return ref.get();
        },
        set(ref, data) {
          staged.push({ ref, data: structuredClone(data) });
        }
      };
      const result = await fn(tx);
      for (const op of staged) {
        ensureCol(op.ref._colName).set(op.ref.id, op.data);
      }
      return result;
    }
  };
}

function makeSignedDokuNotification({ clientId, secretKey, bodyObj, requestId }) {
  const rawBody = Buffer.from(JSON.stringify(bodyObj, null, 2) + '\n', 'utf8');
  const ts = formatDokuTimestamp(new Date());
  const sig = buildDokuSignature({
    clientId,
    requestId,
    requestTimestamp: ts,
    requestTarget: '/api/payment/doku-notification',
    rawBody,
    secretKey
  });
  return {
    headers: { 'Client-Id': clientId, 'Request-Id': requestId, 'Request-Timestamp': ts, Signature: sig },
    rawBody,
    body: bodyObj
  };
}

test('Phase 1A: createEngineOrder enforces authentication, server-side pricing, and module allowlist', async () => {
  const db = createMemoryFirestore({
    payment_products: {
      evt_ticket_1: {
        productId: 'evt_ticket_1',
        moduleCode: 'events',
        sourceRecordId: 'evt_1',
        name: 'Workshop Bambu',
        priceIdr: 75000,
        currency: 'IDR',
        isActive: true
      }
    }
  });

  await assert.rejects(
    () => createEngineOrder({ db, actor: null, body: { sourceModule: 'events', productId: 'evt_ticket_1' } }),
    (err) => err.statusCode === 401
  );

  // Free modules like kodiba / membership cannot be monetized through Payment Engine
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u1' }, body: { sourceModule: 'kodiba', productId: 'evt_ticket_1' } }),
    (err) => err.statusCode === 422 && err.code === 'UNSUPPORTED_PAYMENT_MODULE'
  );

  // Frontend price/discount tampering is ignored; totalIdr is computed strictly server-side
  const order = await createEngineOrder({
    db,
    actor: { uid: 'u1' },
    body: {
      sourceModule: 'events',
      productId: 'evt_ticket_1',
      quantity: 2,
      priceIdr: 1,
      totalIdr: 1,
      discountIdr: 999999
    }
  });
  assert.equal(order.totalIdr, 150000);
  assert.equal(order.paymentStatus, PAYMENT_STATES.CREATED);
  assert.equal(order.fulfillmentStatus, 'pending');
  assert.equal(db._store.get('payment_audit_logs').size, 1);
});

test('Phase 1A: payment success, duplicate webhook idempotency, and single-run fulfillment', async () => {
  const db = createMemoryFirestore({
    payment_products: {
      acad_course_1: {
        productId: 'acad_course_1',
        moduleCode: 'academy',
        sourceRecordId: 'course_bambu_101',
        name: 'Kursus Konstruksi Bambu',
        priceIdr: 200000,
        currency: 'IDR',
        isActive: true
      }
    }
  });
  const actor = { uid: 'u_buyer_1', email: 'buyer@example.com' };
  const order = await createEngineOrder({
    db,
    actor,
    body: { sourceModule: 'academy', productId: 'acad_course_1', quantity: 1 }
  });

  let inquiryStatus = 'SUCCESS';
  let inquiryAmount = 200000;
  let dokuCalls = 0;
  const dokuClient = createDokuClient({
    clientId: 'MCH-TEST-1',
    secretKey: 'SK-TEST-1',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: async (url) => {
      if (String(url).includes('/checkout/v1/payment')) {
        dokuCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ response: { payment: { url: 'https://staging.doku.com/checkout-link-v2/eng-1', token_id: 'tok-1' } } })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          order: { invoice_number: checkout.orderNumber, amount: inquiryAmount },
          transaction: { status: inquiryStatus, original_request_id: 'req-eng-1' }
        })
      };
    }
  });

  const checkout = await initiateEngineCheckout({
    db,
    actor,
    orderId: order.orderId,
    idempotencyKey: 'eng_idem_key_1234',
    dokuClient
  });
  assert.equal(checkout.paymentStatus, PAYMENT_STATES.PENDING);

  // Idempotent retry does not call DOKU again
  const checkoutRetry = await initiateEngineCheckout({
    db,
    actor,
    orderId: order.orderId,
    idempotencyKey: 'eng_idem_key_1234',
    dokuClient
  });
  assert.equal(checkoutRetry.orderNumber, checkout.orderNumber);
  assert.equal(dokuCalls, 1);

  // Mismatched amount webhook -> rejected 409
  const badAmt = makeSignedDokuNotification({
    clientId: 'MCH-TEST-1',
    secretKey: 'SK-TEST-1',
    requestId: 'wh-bad-amt',
    bodyObj: { order: { invoice_number: checkout.orderNumber, amount: 1000 }, transaction: { status: 'SUCCESS' } }
  });
  await assert.rejects(
    () => processDokuNotification({ db, ...badAmt, dokuClient }),
    (err) => err.statusCode === 409 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
  );

  // Valid webhook -> PAID + Academy enrollment fulfilled once
  const validWh = makeSignedDokuNotification({
    clientId: 'MCH-TEST-1',
    secretKey: 'SK-TEST-1',
    requestId: 'wh-ok-1',
    bodyObj: { order: { invoice_number: checkout.orderNumber, amount: 200000 }, transaction: { status: 'SUCCESS' } }
  });
  const wh1 = await processDokuNotification({ db, ...validWh, dokuClient });
  assert.equal(wh1.outcome, 'processed');
  assert.equal(wh1.paymentStatus, PAYMENT_STATES.PAID);

  const savedOrder = db._store.get('payment_orders').get(order.orderId);
  assert.equal(savedOrder.paymentStatus, PAYMENT_STATES.PAID);
  assert.equal(savedOrder.fulfillmentStatus, 'fulfilled');
  assert.equal(db._store.get('academy_enrollments').size, 1);

  // Duplicate webhook replay -> idempotent duplicate, no second fulfillment
  const wh2 = await processDokuNotification({ db, ...validWh, dokuClient });
  assert.equal(wh2.outcome, 'duplicate');
  assert.equal(db._store.get('academy_enrollments').size, 1);

  // Refunded state cannot transition back to PAID
  assert.equal(isValidEngineTransition(PAYMENT_STATES.REFUNDED, PAYMENT_STATES.PAID), false);
});

test('Phase 1A: failed payment, expired payment, and unauthorized cross-user access are blocked', async () => {
  const pastIso = new Date(Date.now() - 10_000).toISOString();
  const db = createMemoryFirestore({
    payment_products: {
      cbr_pkg_1: {
        productId: 'cbr_pkg_1',
        moduleCode: 'cibarani_booking',
        sourceRecordId: 'pkg_weekend',
        name: 'Cibarani Weekend',
        priceIdr: 100000,
        currency: 'IDR',
        isActive: true
      }
    },
    payment_orders: {
      ord_expired: {
        orderId: 'ord_expired',
        userId: 'owner_1',
        sourceModule: 'cibarani_booking',
        productId: 'cbr_pkg_1',
        totalIdr: 100000,
        currency: 'IDR',
        paymentStatus: PAYMENT_STATES.CREATED,
        fulfillmentStatus: 'pending',
        expiresAt: pastIso,
        recordVersion: 1
      }
    }
  });

  const dokuClient = createDokuClient({
    clientId: 'MCH-TEST-1',
    secretKey: 'SK-TEST-1',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: async (url) => {
      if (String(url).includes('/checkout/v1/payment')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ response: { payment: { url: 'https://staging.doku.com/checkout-link-v2/fail-1' } } })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          order: { invoice_number: failCheckout.orderNumber, amount: 100000 },
          transaction: { status: 'FAILED', original_request_id: 'req-fail' }
        })
      };
    }
  });

  // Cross-user checkout & status blocked (403)
  await assert.rejects(
    () => initiateEngineCheckout({ db, actor: { uid: 'attacker_uid' }, orderId: 'ord_expired', idempotencyKey: 'idem_atk_1234', dokuClient }),
    (err) => err.statusCode === 403 && err.code === 'FORBIDDEN_ORDER_ACCESS'
  );
  await assert.rejects(
    () => getEngineOrderStatus({ db, actor: { uid: 'attacker_uid' }, orderId: 'ord_expired', dokuClient }),
    (err) => err.statusCode === 403 && err.code === 'FORBIDDEN_ORDER_ACCESS'
  );

  // Expired order cannot start checkout (409 ORDER_EXPIRED)
  await assert.rejects(
    () => initiateEngineCheckout({ db, actor: { uid: 'owner_1' }, orderId: 'ord_expired', idempotencyKey: 'idem_exp_1234', dokuClient }),
    (err) => err.statusCode === 409 && err.code === 'ORDER_EXPIRED'
  );
  assert.equal(db._store.get('payment_orders').get('ord_expired').paymentStatus, PAYMENT_STATES.EXPIRED);

  // Failed payment webhook never marks PAID or fulfills
  const order2 = await createEngineOrder({ db, actor: { uid: 'owner_1' }, body: { sourceModule: 'cibarani_booking', productId: 'cbr_pkg_1' } });
  const failCheckout = await initiateEngineCheckout({ db, actor: { uid: 'owner_1' }, orderId: order2.orderId, idempotencyKey: 'idem_fail_1234', dokuClient });
  const failWh = makeSignedDokuNotification({
    clientId: 'MCH-TEST-1',
    secretKey: 'SK-TEST-1',
    requestId: 'wh-fail-eng',
    bodyObj: { order: { invoice_number: failCheckout.orderNumber, amount: 100000 }, transaction: { status: 'FAILED' } }
  });
  const resFail = await processDokuNotification({ db, ...failWh, dokuClient });
  assert.equal(resFail.paymentStatus, PAYMENT_STATES.FAILED);
  assert.equal(db._store.get('payment_orders').get(order2.orderId).fulfillmentStatus, 'pending');
  assert.equal(db._store.get('cibarani_payment_fulfillments')?.size || 0, 0);
});

test('Phase 1A: payment rate limiter enforces both per-UID and per-IP caps', () => {
  const limiter = createInMemoryRateLimiter();
  for (let i = 0; i < 12; i++) {
    const r = enforcePaymentRateLimit({ rateLimiter: limiter, action: 'engine-order-create', uid: 'u1', ip: '1.2.3.4', nowMs: 1000 });
    assert.equal(r.allowed, true);
  }
  const uidBlocked = enforcePaymentRateLimit({ rateLimiter: limiter, action: 'engine-order-create', uid: 'u1', ip: '5.6.7.8', nowMs: 1000 });
  assert.equal(uidBlocked.allowed, false);
  assert.equal(uidBlocked.reason, 'PER_MINUTE_LIMIT');

  // Separate UIDs sharing same IP hit per-IP cap (24/min)
  const ipLimiter = createInMemoryRateLimiter();
  for (let i = 0; i < 24; i++) {
    const r = enforcePaymentRateLimit({ rateLimiter: ipLimiter, action: 'engine-checkout', uid: `u_${i}`, ip: '9.9.9.9', nowMs: 2000 });
    assert.equal(r.allowed, true);
  }
  const ipBlocked = enforcePaymentRateLimit({ rateLimiter: ipLimiter, action: 'engine-checkout', uid: 'u_25', ip: '9.9.9.9', nowMs: 2000 });
  assert.equal(ipBlocked.allowed, false);
  assert.equal(extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' } }), '203.0.113.10');
});

test('Phase 1A: firestore.rules protects payment engine collections and YSNJ products while preserving UMKM CRUD', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/payment_orders\/\{docId\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/payment_refunds\/\{docId\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/payment_audit_logs\/\{docId\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/boomboom_payments\/\{docId\}[\s\S]*allow write: if isServerAdmin\(\);/);
  assert.match(rules, /match \/event_transactions\/\{docId\}[\s\S]*allow write: if isServerAdmin\(\);/);
  assert.match(rules, /match \/marketplace_products\/\{docId\}[\s\S]*merchantType != 'ysnj'/);
});

test('Phase 1B: Events, Academy, Cibarani, B2B Pre-Order, BoomBoom NEEDS_PRICING_CONFIG, and user history', async () => {
  const db = createMemoryFirestore({
    community_events: {
      evt_paid_1: { title: 'Simposium Bambu', isPaid: true, ticketPrice: '150000' }
    },
    academy_courses: {
      crs_paid_1: { title: 'Desain Struktur Bambu', isPaid: true, priceIdr: 250000 }
    },
    payment_products: {
      'PKG-WEEKEND-01': { productId: 'PKG-WEEKEND-01', moduleCode: 'cibarani_booking', name: 'Cibarani Weekend', priceIdr: 1000000, currency: 'IDR', isActive: true },
      'PO-BBB-01': { productId: 'PO-BBB-01', moduleCode: 'b2b_preorder', name: 'Bibit Bambu Betung', priceIdr: 15000, minOrder: 500, currency: 'IDR', isActive: true }
    },
    marketplace_orders: {
      mkt_u1: { orderId: 'mkt_u1', buyerUid: 'u_1', totalIdr: 100000, paymentState: 'paid', items: [{ name: 'Bambu' }], createdAt: '2026-12-01T00:00:00.000Z' },
      mkt_u2: { orderId: 'mkt_u2', buyerUid: 'u_2', totalIdr: 99000, paymentState: 'paid', items: [{ name: 'Other' }], createdAt: '2026-12-01T00:00:00.000Z' }
    }
  });

  // 1. Events fallback from community_events
  const evtOrder = await createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'events', productId: 'evt_paid_1', quantity: 2 } });
  assert.equal(evtOrder.totalIdr, 300000);

  // 2. Academy fallback from academy_courses
  const crsOrder = await createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'academy', productId: 'crs_paid_1', quantity: 1 } });
  assert.equal(crsOrder.totalIdr, 250000);

  // 3. Cibarani booking from payment_products
  const cbrOrder = await createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'cibarani_booking', productId: 'PKG-WEEKEND-01', quantity: 2 } });
  assert.equal(cbrOrder.totalIdr, 2000000);

  // 4. B2B Pre-Order minOrder guard
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'b2b_preorder', productId: 'PO-BBB-01', quantity: 10 } }),
    (err) => err.statusCode === 422 && err.code === 'MIN_ORDER_NOT_MET'
  );
  const poOrder = await createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'b2b_preorder', productId: 'PO-BBB-01', quantity: 500 } });
  assert.equal(poOrder.totalIdr, 7500000);

  // 5. BoomBoom without server-side tariff -> NEEDS_PRICING_CONFIG (never assumes fare)
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u_1' }, body: { sourceModule: 'boomboom', productId: 'BoomRide', quantity: 1 } }),
    (err) => err.statusCode === 422 && err.code === 'NEEDS_PRICING_CONFIG'
  );

  // 6. User history returns only u_1's orders (4 engine orders + 1 marketplace order = 5, excludes mkt_u2)
  const history = await listUserPaymentOrders({ db, actor: { uid: 'u_1' } });
  assert.equal(history.length, 5);
  assert.equal(history.some((o) => o.orderId === 'mkt_u2'), false);
});

test('B2B Pre-Order m3 server-side validation: rejects <1 m3, ignores frontend tampering, blocks PO-PBL-03', async () => {
  const db = createMemoryFirestore({
    payment_products: {
      'PO-BBB-01': { productId: 'PO-BBB-01', moduleCode: 'b2b_preorder', name: 'Bamboo Board', priceIdr: 10000000, unit: 'm3', minOrder: 1, minOrderUnit: 'm3', checkoutEnabled: true, isActive: true, currency: 'IDR' },
      'PO-BAK-02': { productId: 'PO-BAK-02', moduleCode: 'b2b_preorder', name: 'Bambu Laminasi', priceIdr: 20000000, unit: 'm3', minOrder: 1, minOrderUnit: 'm3', checkoutEnabled: true, isActive: true, currency: 'IDR' },
      'PO-PBL-03': { productId: 'PO-PBL-03', moduleCode: 'b2b_preorder', name: 'Produk B2B', priceIdr: null, unit: 'pending', minOrder: null, checkoutEnabled: false, isActive: false, currency: 'IDR' }
    }
  });

  // Reject volume < 1 m3 (0 and 0.5)
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u_b2b' }, body: { sourceModule: 'b2b_preorder', productId: 'PO-BBB-01', quantity: 0 } }),
    (err) => err.statusCode === 422 && err.code === 'INVALID_ORDER_INPUT'
  );
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u_b2b' }, body: { sourceModule: 'b2b_preorder', productId: 'PO-BAK-02', quantity: 0.5 } }),
    (err) => err.statusCode === 422 && err.code === 'INVALID_ORDER_INPUT'
  );

  // Reject PO-PBL-03 even if frontend sends tampered price
  await assert.rejects(
    () => createEngineOrder({ db, actor: { uid: 'u_b2b' }, body: { sourceModule: 'b2b_preorder', productId: 'PO-PBL-03', quantity: 1, priceIdr: 1000, totalIdr: 1000 } }),
    (err) => err.statusCode === 404 && err.code === 'PAYMENT_PRODUCT_NOT_FOUND'
  );

  // Compute volume * priceIdr strictly from server, ignoring tampered frontend priceIdr/totalIdr/minOrder
  const boardOrder = await createEngineOrder({
    db,
    actor: { uid: 'u_b2b' },
    body: { sourceModule: 'b2b_preorder', productId: 'PO-BBB-01', quantity: 3, priceIdr: 1, totalIdr: 1, minOrder: 0 }
  });
  assert.equal(boardOrder.totalIdr, 30000000);

  const lamOrder = await createEngineOrder({
    db,
    actor: { uid: 'u_b2b' },
    body: { sourceModule: 'b2b_preorder', productId: 'PO-BAK-02', quantity: 2, priceIdr: 100, totalIdr: 200 }
  });
  assert.equal(lamOrder.totalIdr, 40000000);
});

test('Concurrent checkout guard, upstream failure recovery, and pre-transaction empty-channel guard', async () => {
  const db = createMemoryFirestore({
    payment_products: {
      'PKG-WEEKEND-01': { productId: 'PKG-WEEKEND-01', moduleCode: 'cibarani_booking', name: 'Paket Cibarani', priceIdr: 1000000, currency: 'IDR', isActive: true }
    }
  });
  const order = await createEngineOrder({
    db,
    actor: { uid: 'u_conc' },
    body: { sourceModule: 'cibarani_booking', productId: 'PKG-WEEKEND-01', quantity: 1 }
  });

  // 1. Empty channels fails BEFORE creating any payment_intents
  const emptyClient = createDokuClient({ clientId: 'MCH-1', secretKey: 'SK-1', dokuEnv: 'sandbox', enabledChannels: [] });
  await assert.rejects(
    () => initiateEngineCheckout({ db, actor: { uid: 'u_conc' }, orderId: order.orderId, idempotencyKey: 'idem-empty-01', dokuClient: emptyClient }),
    (err) => err.statusCode === 503 && err.code === 'DOKU_NO_CHANNELS_ENABLED'
  );
  const { createHash } = await import('node:crypto');
  const intentSnap = await db.collection('payment_intents').doc(createHash('sha256').update(order.orderId).digest('hex')).get();
  assert.equal(intentSnap.exists, false);

  // 2. Concurrent checkout calls only trigger 1 DOKU request; second fails closed with CHECKOUT_IN_PROGRESS
  let upstreamCalls = 0;
  let releaseUpstream;
  const slowClient = createDokuClient({
    clientId: 'MCH-1',
    secretKey: 'SK-1',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: async () => {
      upstreamCalls += 1;
      await new Promise((resolve) => { releaseUpstream = resolve; });
      return {
        ok: true,
        status: 200,
        json: async () => ({ response: { payment: { url: 'https://sandbox.doku.com/checkout/conc-1', token_id: 'tok-c1' } } })
      };
    }
  });

  const p1 = initiateEngineCheckout({ db, actor: { uid: 'u_conc' }, orderId: order.orderId, idempotencyKey: 'idem-conc-1', dokuClient: slowClient });
  await new Promise((r) => setTimeout(r, 15));
  const p2 = initiateEngineCheckout({ db, actor: { uid: 'u_conc' }, orderId: order.orderId, idempotencyKey: 'idem-conc-2', dokuClient: slowClient });
  await assert.rejects(p2, (err) => err.statusCode === 409 && err.code === 'CHECKOUT_IN_PROGRESS');
  releaseUpstream();
  const r1 = await p1;
  assert.equal(r1.redirectUrl, 'https://sandbox.doku.com/checkout/conc-1');
  assert.equal(upstreamCalls, 1);

  // 3. Upstream failure marks intent failed so retry succeeds
  const order2 = await createEngineOrder({
    db,
    actor: { uid: 'u_conc' },
    body: { sourceModule: 'cibarani_booking', productId: 'PKG-WEEKEND-01', quantity: 1 }
  });
  let shouldFail = true;
  const flakyClient = createDokuClient({
    clientId: 'MCH-1',
    secretKey: 'SK-1',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: async () => {
      if (shouldFail) return { ok: false, status: 502, json: async () => ({ message: 'Temporary DOKU error' }) };
      return { ok: true, status: 200, json: async () => ({ response: { payment: { url: 'https://sandbox.doku.com/checkout/recovered-1', token_id: 'tok-r1' } } }) };
    }
  });
  await assert.rejects(
    () => initiateEngineCheckout({ db, actor: { uid: 'u_conc' }, orderId: order2.orderId, idempotencyKey: 'idem-fail-1', dokuClient: flakyClient }),
    (err) => err.code === 'DOKU_CHECKOUT_FAILED'
  );
  shouldFail = false;
  const recovered = await initiateEngineCheckout({ db, actor: { uid: 'u_conc' }, orderId: order2.orderId, idempotencyKey: 'idem-retry-2', dokuClient: flakyClient });
  assert.equal(recovered.redirectUrl, 'https://sandbox.doku.com/checkout/recovered-1');
});
