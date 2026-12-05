import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import {
  buildDokuSignature,
  computeDokuDigest,
  createDokuClient,
  createDokuSandboxClient,
  DEFAULT_DOKU_ENABLED_CHANNELS,
  formatDokuTimestamp,
  getDokuChannelAvailability,
  resolveDokuEnabledChannels,
  verifyDokuWebhookSignature
} from '../api/payment/_doku-client.js';
import {
  config as paymentRouterConfig,
  readRequestBodyBuffer
} from '../api/payment/[action].js';
import {
  createDokuCharge,
  createDokuOrder,
  getDokuOrderStatus,
  processDokuNotification
} from '../api/payment/_doku-orchestration.js';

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
    colName,
    id,
    async get() {
      const data = ensureCol(colName).get(id);
      return { exists: data !== undefined, data: () => (data === undefined ? undefined : structuredClone(data)) };
    }
  });
  return {
    _store: store,
    collection(colName) {
      return { doc: (id) => makeRef(colName, id) };
    },
    async runTransaction(fn) {
      const staged = [];
      const tx = {
        async get(ref) {
          return ref.get();
        },
        set(ref, data) {
          staged.push({ type: 'set', ref, data: structuredClone(data) });
        },
        update(ref, partial) {
          staged.push({ type: 'update', ref, partial: structuredClone(partial) });
        }
      };
      const result = await fn(tx);
      for (const op of staged) {
        const col = ensureCol(op.ref.colName);
        if (op.type === 'set') col.set(op.ref.id, op.data);
        else col.set(op.ref.id, { ...(col.get(op.ref.id) || {}), ...op.partial });
      }
      return result;
    }
  };
}

test('DOKU Sandbox client fails closed when credentials are missing or env != sandbox', () => {
  const unconfigured = createDokuSandboxClient({ clientId: '', secretKey: '', dokuEnv: 'sandbox' });
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.errorCode, 'DOKU_NOT_CONFIGURED');

  const prodBlocked = createDokuSandboxClient({ clientId: 'MCH-1', secretKey: 'SEC-1', dokuEnv: 'production' });
  assert.equal(prodBlocked.configured, false);
  assert.equal(prodBlocked.errorCode, 'DOKU_SANDBOX_ONLY');
});

test('DOKU order creation validates server price, rejects tampering, and blocks third-party merchants', async () => {
  const db = createMemoryFirestore({
    marketplace_products: {
      prod_ysnj: { id: 'prod_ysnj', name: 'Bambu Petung YSNJ', priceIdr: 50000, stock: 10, vendor: 'admin_yayasan', merchantType: 'ysnj' },
      prod_3p: { id: 'prod_3p', name: 'Kerajinan Mitra', priceIdr: 75000, stock: 5, vendor: 'toko_budi', merchantType: 'third_party' }
    }
  });

  // 0. Numeric / mock product ID rejected (404)
  await assert.rejects(
    () => createDokuOrder({
      db,
      actor: { uid: 'buyer_1', email: 'buyer@test.id' },
      body: { items: [{ productId: '2', quantity: 1 }], shippingMethod: 'pickup' }
    }),
    (err) => err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND'
  );

  // 1. Tampered total rejected (409)
  await assert.rejects(
    () => createDokuOrder({
      db,
      actor: { uid: 'buyer_1', email: 'buyer@test.id' },
      body: { items: [{ productId: 'prod_ysnj', quantity: 2 }], shippingMethod: 'jne_reg', clientTotalIdr: 1000 }
    }),
    (err) => err.statusCode === 409 && err.code === 'PRICE_TAMPERING_DETECTED'
  );

  // 2. Third-party product rejected (403)
  await assert.rejects(
    () => createDokuOrder({
      db,
      actor: { uid: 'buyer_1', email: 'buyer@test.id' },
      body: { items: [{ productId: 'prod_3p', quantity: 1 }], shippingMethod: 'pickup' }
    }),
    (err) => err.statusCode === 403 && err.code === 'THIRD_PARTY_MERCHANT_NOT_ENABLED'
  );

  // 3. Valid YSNJ order succeeds with server total (50000*2 + 15000 = 115000) and PENDING status
  const order = await createDokuOrder({
    db,
    actor: { uid: 'buyer_1', email: 'buyer@test.id' },
    body: { items: [{ productId: 'prod_ysnj', quantity: 2 }], shippingMethod: 'jne_reg', clientTotalIdr: 115000 },
    idGenerator: () => 'ord_test_1'
  });
  assert.equal(order.totalIdr, 115000);
  assert.equal(order.status, 'pending');
  assert.equal(order.paymentState, 'not_started');
  assert.equal(db._store.get('marketplace_products').get('prod_ysnj').stock, 8);
});

test('DOKU Sandbox charge, webhook verification, inquiry, deduplication, and failed status work end-to-end', async () => {
  const db = createMemoryFirestore({
    marketplace_products: {
      prod_ysnj: { id: 'prod_ysnj', name: 'Bambu Laminasi', priceIdr: 100000, stock: 10, vendor: 'YSNJ' }
    }
  });

  const order = await createDokuOrder({
    db,
    actor: { uid: 'buyer_1', name: 'Budi', email: 'budi@test.id' },
    body: { items: [{ productId: 'prod_ysnj', quantity: 1 }], shippingMethod: 'jne_reg' },
    idGenerator: () => 'ord_doku_e2e'
  });

  let dokuStatus = 'SUCCESS';
  let checkoutCallCount = 0;
  const mockFetch = async (url, init) => {
    if (url.endsWith('/checkout/v1/payment')) {
      checkoutCallCount++;
      assert.equal(url, 'https://api-sandbox.doku.com/checkout/v1/payment');
      assert.ok(init.headers['Client-Id']);
      assert.ok(init.headers['Request-Id']);
      assert.match(init.headers['Request-Timestamp'], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert.match(init.headers['Signature'], /^HMACSHA256=/);
      const parsedBody = JSON.parse(init.body);
      assert.equal(parsedBody.order.payment_due_date, undefined);
      assert.equal(parsedBody.payment.payment_due_date, 60);
      assert.equal(parsedBody.order.amount, 115000);
      assert.equal(parsedBody.order.line_items.reduce((s, i) => s + i.price * i.quantity, 0), 115000);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          response: {
            order: { invoice_number: parsedBody.order.invoice_number },
            payment: { url: 'https://sandbox.doku.com/checkout/mock-session', token_id: 'tok_doku_1' }
          }
        })
      };
    }
    if (url.includes('/orders/v1/status/')) {
      const inv = decodeURIComponent(url.split('/orders/v1/status/')[1]);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          order: { invoice_number: inv, amount: 115000 },
          transaction: { status: dokuStatus, original_request_id: 'req_doku_999' }
        })
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const dokuClient = createDokuSandboxClient({
    clientId: 'MCH-TEST-123',
    secretKey: 'SK-TEST-SECRET',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: mockFetch
  });

  // Charge + Idempotent retry
  const charge1 = await createDokuCharge({
    db,
    actor: { uid: 'buyer_1', name: 'Budi', email: 'budi@test.id' },
    orderId: order.orderId,
    idempotencyKey: 'idem_key_1234567890abcdef',
    dokuClient,
    idGenerator: () => 'doku_intent_1'
  });
  const charge2 = await createDokuCharge({
    db,
    actor: { uid: 'buyer_1', name: 'Budi', email: 'budi@test.id' },
    orderId: order.orderId,
    idempotencyKey: 'idem_key_1234567890abcdef',
    dokuClient
  });
  assert.equal(checkoutCallCount, 1);
  assert.equal(charge1.redirectUrl, 'https://sandbox.doku.com/checkout/mock-session');
  assert.equal(charge2.redirectUrl, charge1.redirectUrl);

  const webhookBody = { order: { invoice_number: charge1.invoiceNumber, amount: 115000 }, transaction: { status: 'SUCCESS' } };
  const rawBody = JSON.stringify(webhookBody);
  const reqTs = formatDokuTimestamp(new Date());
  const reqId = 'wh-req-001';
  const validSig = buildDokuSignature({
    clientId: 'MCH-TEST-123',
    requestId: reqId,
    requestTimestamp: reqTs,
    requestTarget: '/api/payment/doku-notification',
    rawBody,
    secretKey: 'SK-TEST-SECRET'
  });

  // Invalid signature rejected (401)
  await assert.rejects(
    () => processDokuNotification({
      db,
      headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': reqId, 'Request-Timestamp': reqTs, Signature: 'HMACSHA256=invalid' },
      rawBody,
      body: webhookBody,
      dokuClient
    }),
    (err) => err.statusCode === 401 && err.code === 'INVALID_PROVIDER_NOTIFICATION'
  );
  assert.equal(verifyDokuWebhookSignature({
    headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': reqId, 'Request-Timestamp': reqTs, Signature: validSig },
    rawBody,
    requestTarget: '/api/payment/doku-notification',
    clientId: 'MCH-TEST-123',
    secretKey: 'SK-TEST-SECRET'
  }), true);

  // Valid webhook -> paid
  const wh1 = await processDokuNotification({
    db,
    headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': reqId, 'Request-Timestamp': reqTs, Signature: validSig },
    rawBody,
    body: webhookBody,
    dokuClient
  });
  assert.equal(wh1.outcome, 'processed');
  assert.equal(wh1.paymentState, 'paid');

  // Duplicate webhook -> duplicate
  const whDup = await processDokuNotification({
    db,
    headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': reqId, 'Request-Timestamp': reqTs, Signature: validSig },
    rawBody,
    body: webhookBody,
    dokuClient
  });
  assert.equal(whDup.outcome, 'duplicate');

  // Stale FAILED notification cannot downgrade PAID order
  dokuStatus = 'FAILED';
  const whStaleSig = buildDokuSignature({
    clientId: 'MCH-TEST-123',
    requestId: 'wh-req-002',
    requestTimestamp: reqTs,
    requestTarget: '/api/payment/doku-notification',
    rawBody,
    secretKey: 'SK-TEST-SECRET'
  });
  const whStale = await processDokuNotification({
    db,
    headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': 'wh-req-002', 'Request-Timestamp': reqTs, Signature: whStaleSig },
    rawBody,
    body: webhookBody,
    dokuClient
  });
  assert.equal(whStale.outcome, 'ignored_stale');
  const statusRes = await getDokuOrderStatus({ db, actor: { uid: 'buyer_1' }, orderId: order.orderId });
  assert.equal(statusRes.paymentState, 'paid');
});

test('Failed DOKU payment never transitions order to paid', async () => {
  const db = createMemoryFirestore({
    marketplace_products: {
      prod_ysnj: { id: 'prod_ysnj', name: 'Bambu Apus', priceIdr: 50000, stock: 5, vendor: 'admin_yayasan' }
    }
  });
  const order = await createDokuOrder({
    db,
    actor: { uid: 'buyer_2', email: 'b2@test.id' },
    body: { items: [{ productId: 'prod_ysnj', quantity: 1 }], shippingMethod: 'pickup' },
    idGenerator: () => 'ord_fail_1'
  });
  const dokuClient = createDokuSandboxClient({
    clientId: 'MCH-TEST-123',
    secretKey: 'SK-TEST-SECRET',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: async (url, init) => {
      if (url.endsWith('/checkout/v1/payment')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            response: {
              order: { invoice_number: JSON.parse(init.body).order.invoice_number },
              payment: { url: 'https://sandbox.doku.com/checkout/fail-session', token_id: 'tok_fail' }
            }
          })
        };
      }
      const inv = decodeURIComponent(url.split('/orders/v1/status/')[1]);
      return {
        ok: true,
        status: 200,
        json: async () => ({ order: { invoice_number: inv, amount: 50000 }, transaction: { status: 'FAILED' } })
      };
    }
  });

  const charge = await createDokuCharge({
    db,
    actor: { uid: 'buyer_2', email: 'b2@test.id' },
    orderId: order.orderId,
    idempotencyKey: 'idem_fail_1234567890abcdef',
    dokuClient,
    idGenerator: () => 'doku_fail_intent'
  });
  const body = { order: { invoice_number: charge.invoiceNumber, amount: 50000 }, transaction: { status: 'FAILED' } };
  const rawBody = JSON.stringify(body);
  const ts = formatDokuTimestamp(new Date());
  const sig = buildDokuSignature({
    clientId: 'MCH-TEST-123',
    requestId: 'wh-fail-1',
    requestTimestamp: ts,
    requestTarget: '/api/payment/doku-notification',
    rawBody,
    secretKey: 'SK-TEST-SECRET'
  });
  const res = await processDokuNotification({
    db,
    headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': 'wh-fail-1', 'Request-Timestamp': ts, Signature: sig },
    rawBody,
    body,
    dokuClient
  });
  assert.equal(res.paymentState, 'failed');
  assert.equal(db._store.get('marketplace_orders').get(order.orderId).status, 'failed');
});

test('Firestore rules lock marketplace_orders updates and payment ledger writes from clients', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/marketplace_orders\/\{docId\}[\s\S]*allow update: if isServerAdmin\(\);/);
  assert.match(rules, /match \/payment_intents\/\{docId\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/webhook_events\/\{docId\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/marketplace_audit_events\/\{docId\}[\s\S]*allow write: if false;/);
});

test('payment router disables Vercel bodyParser and reads raw stream once as Buffer', async () => {
  assert.equal(paymentRouterConfig?.api?.bodyParser, false);

  const prettyRaw = '{\n  "order": {\n    "invoice_number": "INV-RAW-1",\n    "amount": 100000\n  },\n  "transaction": {\n    "status": "SUCCESS"\n  }\n}\n';
  let readIterations = 0;
  const stream = Readable.from([Buffer.from(prettyRaw.slice(0, 25), 'utf8'), Buffer.from(prettyRaw.slice(25), 'utf8')]);
  const origIterator = stream[Symbol.asyncIterator].bind(stream);
  stream[Symbol.asyncIterator] = async function* () {
    readIterations += 1;
    yield* origIterator();
  };

  const buf1 = await readRequestBodyBuffer(stream);
  const buf2 = await readRequestBodyBuffer(stream);
  assert.equal(Buffer.isBuffer(buf1), true);
  assert.equal(buf1.toString('utf8'), prettyRaw);
  assert.equal(buf1, buf2);
  assert.equal(readIterations, 1);

  await assert.rejects(
    () => readRequestBodyBuffer(Readable.from([Buffer.alloc(32)]), { maxBytes: 16 }),
    (err) => err.statusCode === 413 && err.code === 'PAYLOAD_TOO_LARGE'
  );
});

test('DOKU Digest and signature verification use exact raw Buffer with whitespace/newlines and reject tampered body', async () => {
  const prettyRaw = '{\n  "order": {\n    "invoice_number": "INV-doku_raw_1",\n    "amount": 100000\n  },\n  "transaction": {\n    "status": "SUCCESS"\n  }\n}\n';
  const rawBuffer = Buffer.from(prettyRaw, 'utf8');
  const parsedBody = JSON.parse(prettyRaw);

  assert.notEqual(computeDokuDigest(rawBuffer), computeDokuDigest(JSON.stringify(parsedBody)));

  const ts = formatDokuTimestamp(new Date());
  const sig = buildDokuSignature({
    clientId: 'MCH-TEST-123',
    requestId: 'wh-raw-1',
    requestTimestamp: ts,
    requestTarget: '/api/payment/doku-notification',
    rawBody: rawBuffer,
    secretKey: 'SK-TEST-SECRET'
  });

  assert.equal(
    verifyDokuWebhookSignature({
      headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': 'wh-raw-1', 'Request-Timestamp': ts, Signature: sig },
      rawBody: rawBuffer,
      requestTarget: '/api/payment/doku-notification',
      clientId: 'MCH-TEST-123',
      secretKey: 'SK-TEST-SECRET'
    }),
    true
  );

  // If body is re-serialized via JSON.stringify or tampered, signature must fail
  assert.equal(
    verifyDokuWebhookSignature({
      headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': 'wh-raw-1', 'Request-Timestamp': ts, Signature: sig },
      rawBody: Buffer.from(JSON.stringify(parsedBody), 'utf8'),
      requestTarget: '/api/payment/doku-notification',
      clientId: 'MCH-TEST-123',
      secretKey: 'SK-TEST-SECRET'
    }),
    false
  );
  assert.equal(
    verifyDokuWebhookSignature({
      headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': 'wh-raw-1', 'Request-Timestamp': ts, Signature: sig },
      rawBody: Buffer.from(prettyRaw.replace('100000', '999999'), 'utf8'),
      requestTarget: '/api/payment/doku-notification',
      clientId: 'MCH-TEST-123',
      secretKey: 'SK-TEST-SECRET'
    }),
    false
  );
});

test('DOKU notification rejects invoice/amount mismatches and deduplicates duplicate webhooks', async () => {
  const db = createMemoryFirestore({
    marketplace_products: { prod_1: { id: 'prod_1', name: 'Bambu', priceIdr: 50000, stock: 5, merchantType: 'ysnj' } }
  });
  const actor = { uid: 'buyer_2', email: 'b2@example.com' };
  const order = await createDokuOrder({
    db,
    actor,
    body: { items: [{ productId: 'prod_1', quantity: 1 }], shippingCostIdr: 0 }
  });

  let inquiryStatus = 'SUCCESS';
  let inquiryAmount = 50000;
  const mockFetch = async (url) => {
    if (String(url).includes('/checkout/v1/payment')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ response: { payment: { url: 'https://sandbox.doku.com/checkout-link-v2/test-2' } } })
      };
    }
    const reqInv = decodeURIComponent(String(url).split('/').pop());
    return {
      ok: true,
      status: 200,
      json: async () => ({
        order: { invoice_number: reqInv, amount: inquiryAmount },
        transaction: { status: inquiryStatus, original_request_id: 'req-dup-1' }
      })
    };
  };
  const dokuClient = createDokuSandboxClient({
    clientId: 'MCH-TEST-123',
    secretKey: 'SK-TEST-SECRET',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA'],
    fetchImpl: mockFetch
  });
  const charge = await createDokuCharge({ db, actor, orderId: order.orderId, idempotencyKey: 'idem-dup-key-123456', dokuClient });

  const makeSigned = (bodyObj, reqId) => {
    const rawBuffer = Buffer.from(JSON.stringify(bodyObj, null, 2) + '\n', 'utf8');
    const ts = formatDokuTimestamp(new Date());
    const sig = buildDokuSignature({
      clientId: 'MCH-TEST-123',
      requestId: reqId,
      requestTimestamp: ts,
      requestTarget: '/api/payment/doku-notification',
      rawBody: rawBuffer,
      secretKey: 'SK-TEST-SECRET'
    });
    return {
      headers: { 'Client-Id': 'MCH-TEST-123', 'Request-Id': reqId, 'Request-Timestamp': ts, Signature: sig },
      rawBody: rawBuffer,
      body: bodyObj
    };
  };

  // Invoice mismatch -> 404 PAYMENT_INTENT_NOT_FOUND
  const badInv = makeSigned({ order: { invoice_number: 'INV-UNKNOWN', amount: 50000 }, transaction: { status: 'SUCCESS' } }, 'wh-bad-inv');
  await assert.rejects(
    () => processDokuNotification({ db, ...badInv, dokuClient }),
    (err) => err.statusCode === 404 && err.code === 'PAYMENT_INTENT_NOT_FOUND'
  );

  // Amount mismatch -> 409 PAYMENT_AMOUNT_MISMATCH
  const badAmt = makeSigned({ order: { invoice_number: charge.invoiceNumber, amount: 12345 }, transaction: { status: 'SUCCESS' } }, 'wh-bad-amt');
  await assert.rejects(
    () => processDokuNotification({ db, ...badAmt, dokuClient }),
    (err) => err.statusCode === 409 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
  );

  // Valid webhook with pretty-printed Buffer -> processed (paid)
  const validWh = makeSigned({ order: { invoice_number: charge.invoiceNumber, amount: 50000 }, transaction: { status: 'SUCCESS' } }, 'wh-ok-1');
  const first = await processDokuNotification({ db, ...validWh, dokuClient });
  assert.equal(first.outcome, 'processed');
  assert.equal(first.paymentState, 'paid');

  // Exact duplicate webhook -> duplicate (idempotent)
  const dup = await processDokuNotification({ db, ...validWh, dokuClient });
  assert.equal(dup.outcome, 'duplicate');
  assert.equal(dup.paymentState, 'paid');
});

test('createDokuClient fails closed when DOKU_ENABLED_CHANNELS is missing/empty/unapproved, blocks QRIS & SNAP, and isolates env', async () => {
  const invalidEnv = createDokuClient({ clientId: 'MCH-1', secretKey: 'SEC-1', dokuEnv: 'staging' });
  assert.equal(invalidEnv.configured, false);
  assert.equal(invalidEnv.errorCode, 'DOKU_INVALID_ENV');

  // 1. Default & missing/empty env -> empty channels (CREDIT_CARD & VIRTUAL_ACCOUNT_BCA never auto-enabled)
  assert.deepEqual(DEFAULT_DOKU_ENABLED_CHANNELS, []);
  assert.deepEqual(resolveDokuEnabledChannels(undefined), []);
  assert.deepEqual(resolveDokuEnabledChannels(''), []);
  assert.deepEqual(resolveDokuEnabledChannels('   '), []);

  // 2. Unapproved / SNAP / QRIS without approval -> rejected
  assert.deepEqual(resolveDokuEnabledChannels('SNAP_VA_BCA,UNKNOWN_CHANNEL'), []);
  assert.deepEqual(resolveDokuEnabledChannels('QRIS'), []);
  assert.deepEqual(resolveDokuEnabledChannels('QRIS,VIRTUAL_ACCOUNT_MANDIRI'), ['VIRTUAL_ACCOUNT_MANDIRI']);
  assert.deepEqual(resolveDokuEnabledChannels('QRIS', { allowQris: true }), ['QRIS']);

  // 3. Presence of credentials alone never activates channels
  const noChannelsClient = createDokuClient({
    clientId: 'BRN-PROD-1',
    secretKey: 'SK-PROD-1',
    dokuEnv: 'production',
    enabledChannels: resolveDokuEnabledChannels(undefined),
    fetchImpl: async () => {
      throw new Error('Must not call upstream DOKU when no channels are enabled');
    }
  });
  assert.deepEqual(noChannelsClient.enabledChannels, []);
  await assert.rejects(
    () => noChannelsClient.createCheckoutPayment({
      invoiceNumber: 'INV-NO-CHAN',
      amountIdr: 100000,
      customer: { uid: 'u1', name: 'Buyer', email: 'b@example.com' },
      items: [{ productId: 'ysnj_1', name: 'Bambu', quantity: 1, unitPriceIdr: 100000 }],
      callbackUrl: 'https://www.bamboochain.id/marketplace'
    }),
    (err) => err.statusCode === 503 && err.code === 'DOKU_NO_CHANNELS_ENABLED'
  );

  // 4. Only explicitly allowlisted channels are active; sandbox vs production stay isolated
  let capturedUrl = null;
  let capturedPayload = null;
  const prodClient = createDokuClient({
    clientId: 'BRN-PROD-1',
    secretKey: 'SK-PROD-1',
    dokuEnv: 'production',
    enabledChannels: resolveDokuEnabledChannels('VIRTUAL_ACCOUNT_MANDIRI,QRIS,SNAP_VA_BCA'),
    fetchImpl: async (url, opts) => {
      capturedUrl = url;
      capturedPayload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ response: { payment: { url: 'https://checkout.doku.com/v2/prod-1', token_id: 'tok-prod' } } })
      };
    }
  });
  assert.equal(prodClient.configured, true);
  assert.equal(prodClient.environment, 'production');
  assert.equal(prodClient.baseUrl, 'https://api.doku.com');

  const res = await prodClient.createCheckoutPayment({
    invoiceNumber: 'INV-PROD-1',
    amountIdr: 100000,
    customer: { uid: 'u1', name: 'Buyer', email: 'b@example.com' },
    items: [{ productId: 'ysnj_1', name: 'Bambu', quantity: 1, unitPriceIdr: 100000 }],
    callbackUrl: 'https://www.bamboochain.id/marketplace'
  });
  assert.equal(capturedUrl, 'https://api.doku.com/checkout/v1/payment');
  assert.deepEqual(capturedPayload.payment.payment_method_types, ['VIRTUAL_ACCOUNT_MANDIRI']);
  assert.equal(capturedPayload.payment.payment_method_types.includes('QRIS'), false);
  assert.equal(capturedPayload.payment.payment_method_types.includes('CREDIT_CARD'), false);
  assert.equal(capturedPayload.payment.payment_method_types.includes('VIRTUAL_ACCOUNT_BCA'), false);
  assert.equal(res.environment, 'production');
});

test('DOKU channel availability separates Sandbox vs Production env vars and hides unapproved methods', () => {
  const mixedEnv = {
    DOKU_SANDBOX_ENABLED_CHANNELS: 'VIRTUAL_ACCOUNT_BCA,CREDIT_CARD',
    DOKU_PRODUCTION_ENABLED_CHANNELS: ''
  };
  assert.deepEqual(
    resolveDokuEnabledChannels(undefined, { dokuEnv: 'sandbox', env: mixedEnv }),
    ['VIRTUAL_ACCOUNT_BCA', 'CREDIT_CARD']
  );
  assert.deepEqual(
    resolveDokuEnabledChannels(undefined, { dokuEnv: 'production', env: mixedEnv }),
    []
  );

  const prodEmptyClient = createDokuClient({
    clientId: 'BRN-PROD-1',
    secretKey: 'SK-PROD-1',
    dokuEnv: 'production',
    enabledChannels: []
  });
  const prodAvail = getDokuChannelAvailability(prodEmptyClient);
  assert.equal(prodAvail.checkoutAvailable, false);
  assert.deepEqual(prodAvail.activeChannels, []);
  assert.equal(prodAvail.unavailableChannels.every((c) => c.status === 'ACTIVATING'), true);

  const sandboxClient = createDokuClient({
    clientId: 'BRN-SBX-1',
    secretKey: 'SK-SBX-1',
    dokuEnv: 'sandbox',
    enabledChannels: ['VIRTUAL_ACCOUNT_BCA', 'CREDIT_CARD']
  });
  const sbxAvail = getDokuChannelAvailability(sandboxClient);
  assert.equal(sbxAvail.checkoutAvailable, true);
  assert.deepEqual(sbxAvail.activeChannels.map((c) => c.code), ['VIRTUAL_ACCOUNT_BCA', 'CREDIT_CARD']);
  assert.deepEqual(sbxAvail.unavailableChannels.map((c) => c.code), ['QRIS']);
});
