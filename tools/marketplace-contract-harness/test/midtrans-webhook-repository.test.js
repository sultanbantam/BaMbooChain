import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import webhookModule from '../../../services/marketplace-service/midtrans-webhook-repository.cjs';
import { createMidtransSandboxNotificationHandler } from '../../../api/payment/_midtrans-notification.js';

const { createFirestoreMidtransWebhookRepository } = webhookModule;
const serverKey = 'synthetic-only-server-key';
const intentId = 'synthetic-payment-intent-001';
const orderId = 'synthetic-order-webhook-001';

class SyntheticFirestore {
  data = new Map();
  collection(name) { return { doc: id => ({ path: `${name}/${id}` }) }; }
  async runTransaction(work) {
    const staged = new Map();
    const tx = {
      get: async ref => {
        const value = staged.has(ref.path) ? staged.get(ref.path) : this.data.get(ref.path);
        return { exists: value !== undefined, data: () => structuredClone(value) };
      },
      set: (ref, value) => staged.set(ref.path, structuredClone(value))
    };
    const result = await work(tx);
    for (const [path, value] of staged) this.data.set(path, value);
    return structuredClone(result);
  }
  seed(path, value) { this.data.set(path, structuredClone(value)); }
  get(path) { return this.data.get(path); }
}
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
function makeDb(paymentState = 'pending') {
  const db = new SyntheticFirestore();
  db.seed(`payment_intent_ids/${hash(intentId)}`, { orderId, intentId });
  db.seed(`payment_intents/${hash(orderId)}`, { intentId, orderId, buyerUid: 'synthetic-buyer', payeeId: 'synthetic-payee',
    merchantOfRecordId: 'synthetic-mor', amountMinor: 24000, currency: 'IDR', provider: 'midtrans',
    providerOrderId: intentId, state: paymentState });
  db.seed(`marketplace_orders/${orderId}`, { orderId, buyerUid: 'synthetic-buyer', totalIdr: 24000, currency: 'IDR',
    orderState: 'submitted', paymentState, fulfillmentState: 'not_started', settlementState: 'not_started', recordVersion: 3,
    items: [{ productId: 'synthetic-product', quantity: 2, unitPriceIdr: 12000 }] });
  db.seed(`provider_transactions/${intentId}`, { intentId, provider: 'midtrans', providerOrderId: intentId,
    providerTransactionId: 'synthetic-provider-tx',
    providerState: paymentState === 'paid' ? 'settlement' : 'pending', amountMinor: 24000, currency: 'IDR' });
  return db;
}
function signedNotification(statusCode = '200', grossAmount = '24000.00', transactionId = 'synthetic-provider-tx') {
  const notification = { order_id: intentId, status_code: statusCode, gross_amount: grossAmount,
    transaction_id: transactionId, currency: 'IDR' };
  notification.signature_key = createHash('sha512').update(notification.order_id + statusCode + grossAmount + serverKey).digest('hex');
  return notification;
}
function status(transactionStatus, statusCode = '200') {
  return { provider: 'midtrans', environment: 'sandbox', orderId: intentId,
    transactionId: 'synthetic-provider-tx', statusCode, transactionStatus,
    fraudStatus: null, grossAmount: '24000.00', currency: 'IDR' };
}

test('verified provider status is idempotently recorded as payment success while settlement stays separate', async () => {
  const db = makeDb('pending');
  const repo = createFirestoreMidtransWebhookRepository({ firestore: db, clock: () => new Date('2026-07-01T00:00:00Z') });
  const notification = signedNotification();
  const first = await repo.processProviderStatus({ notification, status: status('settlement') });
  assert.equal(first.outcome, 'processed');
  assert.equal(db.get(`marketplace_orders/${orderId}`).paymentState, 'paid');
  assert.equal(db.get(`marketplace_orders/${orderId}`).settlementState, 'not_started');
  const duplicate = await repo.processProviderStatus({ notification, status: status('settlement') });
  assert.deepEqual(duplicate, { outcome: 'duplicate' });
  assert.equal([...db.data.keys()].filter(path => path.startsWith('webhook_events/')).length, 1);
});

test('status inquiry prevents out-of-order pending notification from downgrading paid order', async () => {
  const db = makeDb('paid');
  const repo = createFirestoreMidtransWebhookRepository({ firestore: db });
  const result = await repo.processProviderStatus({ notification: signedNotification('201'), status: status('pending', '201') });
  assert.equal(result.outcome, 'ignored_stale');
  assert.equal(db.get(`marketplace_orders/${orderId}`).paymentState, 'paid');
  assert.equal([...db.data.keys()].filter(path => path.startsWith('webhook_events/')).length, 1);
});

test('provider amount, currency, transaction reference, and IDR precision must match before state change', async () => {
  const db = makeDb('pending');
  const repo = createFirestoreMidtransWebhookRepository({ firestore: db });
  await assert.rejects(repo.processProviderStatus({ notification: signedNotification(), status: { ...status('settlement'), grossAmount: '1.00' } }),
    error => error.code === 'PAYMENT_AMOUNT_MISMATCH');
  await assert.rejects(repo.processProviderStatus({ notification: signedNotification(), status: { ...status('settlement'), currency: 'USD' } }),
    error => error.code === 'INVALID_VERIFIED_PROVIDER_EVENT');
  await assert.rejects(repo.processProviderStatus({ notification: signedNotification(), status: { ...status('settlement'), transactionId: 'other-tx' } }),
    error => error.code === 'PROVIDER_TRANSACTION_MISMATCH');
  await assert.rejects(repo.processProviderStatus({ notification: signedNotification('200', '24000.01'), status: { ...status('settlement'), grossAmount: '24000.01' } }),
    error => error.code === 'INVALID_IDR_FRACTION');
  assert.equal(db.get(`marketplace_orders/${orderId}`).paymentState, 'pending');
});

test('refund notification is only recorded as reported and never marks settlement refunded', async () => {
  const db = makeDb('paid');
  const repo = createFirestoreMidtransWebhookRepository({ firestore: db });
  const result = await repo.processProviderStatus({ notification: signedNotification(), status: status('refund') });
  assert.equal(result.paymentState, 'refund_reported');
  assert.equal(db.get(`marketplace_orders/${orderId}`).settlementState, 'not_started');
});

test('notification handler verifies signature, always inquires sandbox, and acknowledges only durable outcomes', async () => {
  let inquiries = 0;
  const db = makeDb('pending');
  const repo = createFirestoreMidtransWebhookRepository({ firestore: db });
  const handler = createMidtransSandboxNotificationHandler({ serverKey,
    statusInquiry: { environment: 'sandbox', async getTransactionStatus({ orderId: actual }) { inquiries += 1; assert.equal(actual, intentId); return status('settlement'); } },
    webhookRepository: repo
  });
  const res = { code: 200, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, setHeader() {} };
  await handler({ method: 'POST', body: { ...signedNotification(), extraFutureField: 'ignored' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.outcome, 'processed');
  assert.equal(inquiries, 1);
  const invalidRes = { ...res, code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ method: 'POST', body: { ...signedNotification(), signature_key: '0'.repeat(128) } }, invalidRes);
  assert.equal(invalidRes.code, 401);
  assert.equal(inquiries, 1);
});
