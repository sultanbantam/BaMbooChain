import test from 'node:test';
import assert from 'node:assert/strict';
import { createMidtransSandboxChargeHandler } from '../../../api/payment/_midtrans-orchestration.js';

function response() {
  return { statusCode: 200, body: null, headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
function dependencies(overrides = {}) {
  const calls = { provider: 0, intent: 0, uncertain: 0 };
  const deps = {
    authenticator: { async resolveActor(req) {
      if (req.headers?.authorization !== 'Bearer synthetic-token') throw new Error('synthetic unauthenticated');
      return { uid: 'synthetic-buyer' };
    } },
    orders: { async getById() { return ({ orderId: 'synthetic-order', buyerUid: 'synthetic-buyer',
      orderState: 'submitted', paymentState: 'not_started', currency: 'IDR', totalIdr: 36000,
      items: [{ productId: 'synthetic-product', quantity: 3, unitPriceIdr: 12000 }] }); } },
    payees: { async resolveMarketplacePayee() { return ({ status: 'approved', verificationStatus: 'verified',
      featureScope: 'marketplace', payeeId: 'synthetic-payee', merchantOfRecordId: 'synthetic-mor', provider: 'midtrans' }); } },
    paymentIntents: {
      async createOrGet(input) { calls.intent += 1; return { created: true, intent: { intentId: 'synthetic-payment-intent',
        providerOrderId: 'synthetic-provider-order', orderId: input.orderId, buyerUid: input.buyerUid, payeeId: input.payeeId,
        merchantOfRecordId: input.merchantOfRecordId, amountMinor: input.amountMinor, currency: 'IDR', provider: 'midtrans',
        state: 'provider_request_pending' } }; },
      async attachProviderTransaction() { return true; },
      async markProviderRequestUncertain() { calls.uncertain += 1; return true; }
    },
    provider: { environment: 'sandbox', async createTransaction(input) { calls.provider += 1;
      assert.deepEqual(input, { orderId: 'synthetic-provider-order', grossAmountIdr: 36000 });
      return { provider: 'midtrans', environment: 'sandbox', state: 'pending', token: 'synthetic-snap-token', redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/synthetic' };
    } },
    calls
  };
  return { ...deps, ...overrides, calls };
}
function request(body = { orderId: 'synthetic-order' }, auth = true) {
  return { method: 'POST', headers: { ...(auth ? { authorization: 'Bearer synthetic-token' } : {}), 'idempotency-key': 'synthetic-payment-key-0001' }, body };
}

test('sandbox charge uses stored order amount, explicit verified payee and pending-only response', async () => {
  const deps = dependencies();
  const handler = createMidtransSandboxChargeHandler(deps);
  const res = response();
  await handler(request(), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { paymentIntentId: 'synthetic-payment-intent', paymentState: 'pending', provider: 'midtrans',
    token: 'synthetic-snap-token', redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/synthetic' });
  assert.equal(Object.hasOwn(res.body, 'success'), false);
  assert.equal(deps.calls.provider, 1);
});

test('charge denies unauthenticated, spoofed, mismatched, and unapproved-payee requests before provider call', async () => {
  const deps = dependencies();
  const handler = createMidtransSandboxChargeHandler(deps);
  const noAuth = response(); await handler(request(undefined, false), noAuth); assert.equal(noAuth.statusCode, 401);
  const spoofed = response(); await handler(request({ orderId: 'synthetic-order', amount: 1, payeeId: 'forged' }), spoofed); assert.equal(spoofed.statusCode, 422);

  const wrongBuyer = dependencies({ orders: { async getById() { return { orderId: 'synthetic-order', buyerUid: 'someone-else' }; } } });
  const wrongBuyerRes = response(); await createMidtransSandboxChargeHandler(wrongBuyer)(request(), wrongBuyerRes); assert.equal(wrongBuyerRes.statusCode, 404);

  const wrongAmount = dependencies({ orders: { async getById() { return ({ orderId: 'synthetic-order', buyerUid: 'synthetic-buyer',
    orderState: 'submitted', paymentState: 'not_started', currency: 'IDR', totalIdr: 1,
    items: [{ productId: 'synthetic-product', quantity: 3, unitPriceIdr: 12000 }] }); } } });
  const wrongAmountRes = response(); await createMidtransSandboxChargeHandler(wrongAmount)(request(), wrongAmountRes); assert.equal(wrongAmountRes.statusCode, 409);

  const unapprovedPayee = dependencies({ payees: { async resolveMarketplacePayee() { return null; } } });
  const payeeRes = response(); await createMidtransSandboxChargeHandler(unapprovedPayee)(request(), payeeRes); assert.equal(payeeRes.statusCode, 409);
  assert.equal(deps.calls.provider, 0);
  assert.equal(wrongBuyer.calls.provider, 0);
  assert.equal(wrongAmount.calls.provider, 0);
  assert.equal(unapprovedPayee.calls.provider, 0);
});

test('charge remains unavailable without trusted services and rejects production provider adapter', async () => {
  let res = response(); await createMidtransSandboxChargeHandler()(request(), res); assert.equal(res.statusCode, 503);
  const production = dependencies({ provider: { environment: 'production', async createTransaction() { throw new Error('must not call'); } } });
  res = response(); await createMidtransSandboxChargeHandler(production)(request(), res); assert.equal(res.statusCode, 503);
  assert.equal(production.calls.provider, 0);
});

test('an idempotent retry returns the existing pending intent and never calls the provider twice', async () => {
  const deps = dependencies({ paymentIntents: {
    async createOrGet() { deps.calls.intent += 1; return { created: false, intent: { intentId: 'synthetic-payment-intent',
      providerOrderId: 'synthetic-provider-order', orderId: 'synthetic-order', buyerUid: 'synthetic-buyer',
      payeeId: 'synthetic-payee', merchantOfRecordId: 'synthetic-mor', amountMinor: 36000,
      currency: 'IDR', provider: 'midtrans', state: 'pending', providerToken: 'synthetic-existing-token',
      redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/synthetic' } }; },
    async attachProviderTransaction() { throw new Error('must not call'); },
    async markProviderRequestUncertain() { throw new Error('must not call'); }
  } });
  const res = response(); await createMidtransSandboxChargeHandler(deps)(request(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.token, 'synthetic-existing-token');
  assert.equal(deps.calls.provider, 0);
});

test('provider error marks the intent uncertain so retries cannot create duplicate charges', async () => {
  const deps = dependencies({ provider: { environment: 'sandbox', async createTransaction() { deps.calls.provider += 1; throw new Error('synthetic network failure'); } } });
  const handler = createMidtransSandboxChargeHandler(deps);
  const res = response(); await handler(request(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(deps.calls.uncertain, 1);
});
