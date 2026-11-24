import { createHash } from 'node:crypto';

/**
 * Composes trusted order/payee/intent repositories with the sandbox provider.
 * Every dependency is mandatory. There is deliberately no default repository,
 * payee, amount, provider transport, or credential source.
 */
export function createMidtransSandboxChargeHandler({ authenticator, orders, payees, paymentIntents, provider } = {}) {
  const configured = authenticator?.resolveActor && orders?.getById && payees?.resolveMarketplacePayee &&
    paymentIntents?.createOrGet && paymentIntents?.attachProviderTransaction && provider?.environment === 'sandbox' && provider?.createTransaction;
  if (!configured) return unavailableHandler;

  return async function midtransSandboxChargeHandler(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');
    res.setHeader?.('Vary', 'Origin');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    try {
      let actor;
      try { actor = await authenticator.resolveActor(req); }
      catch { return res.status(401).json({ error: 'UNAUTHENTICATED' }); }
      if (!actor || typeof actor.uid !== 'string' || !actor.uid.trim()) return res.status(401).json({ error: 'UNAUTHENTICATED' });
      if (!isPlainObject(req.body) || Object.keys(req.body).some(field => field !== 'orderId') ||
          typeof req.body.orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(req.body.orderId)) {
        return res.status(422).json({ error: 'INVALID_REQUEST' });
      }
      const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
      if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._~-]{16,128}$/u.test(idempotencyKey)) {
        return res.status(422).json({ error: 'IDEMPOTENCY_KEY_REQUIRED' });
      }
      const order = await orders.getById(req.body.orderId);
      if (!order || order.buyerUid !== actor.uid) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });
      const amountMinor = calculateTrustedOrderTotal(order);
      if (order.orderState !== 'submitted' || !['not_started', 'pending'].includes(order.paymentState) || order.currency !== 'IDR') {
        return res.status(409).json({ error: 'ORDER_NOT_PAYABLE' });
      }
      if (!Number.isSafeInteger(order.totalIdr) || order.totalIdr !== amountMinor || amountMinor < 1) {
        return res.status(409).json({ error: 'ORDER_TOTAL_INVALID' });
      }
      const payee = await payees.resolveMarketplacePayee(order);
      if (!isApprovedPayee(payee)) return res.status(409).json({ error: 'PAYEE_UNAVAILABLE' });

      const intentInput = Object.freeze({
        orderId: order.orderId,
        buyerUid: actor.uid,
        payeeId: payee.payeeId,
        merchantOfRecordId: payee.merchantOfRecordId,
        amountMinor,
        currency: 'IDR',
        provider: 'midtrans',
        idempotencyKey,
        requestHash: hash(JSON.stringify({ orderId: order.orderId, amountMinor, payeeId: payee.payeeId, merchantOfRecordId: payee.merchantOfRecordId }))
      });
      const created = await paymentIntents.createOrGet(intentInput);
      if (!created?.intent || created.intent.buyerUid !== actor.uid || created.intent.orderId !== order.orderId ||
          created.intent.amountMinor !== amountMinor || created.intent.currency !== 'IDR' ||
          created.intent.provider !== 'midtrans' || created.intent.payeeId !== payee.payeeId ||
          created.intent.merchantOfRecordId !== payee.merchantOfRecordId) {
        return res.status(503).json({ error: 'PAYMENT_INTENT_UNAVAILABLE' });
      }
      if (!created.created) {
        if (created.intent.state === 'pending' && created.intent.providerToken && created.intent.redirectUrl) {
          return res.status(200).json(paymentRequestResponse(created.intent));
        }
        return res.status(409).json({ error: 'PAYMENT_REQUIRES_STATUS_INQUIRY' });
      }
      if (created.intent.state !== 'provider_request_pending') return res.status(503).json({ error: 'PAYMENT_INTENT_UNAVAILABLE' });

      let providerResponse;
      try {
        providerResponse = await provider.createTransaction({
          orderId: created.intent.providerOrderId || created.intent.intentId,
          grossAmountIdr: amountMinor
        });
      } catch {
        await paymentIntents.markProviderRequestUncertain?.(created.intent.intentId);
        return res.status(503).json({ error: 'PAYMENT_PROVIDER_UNAVAILABLE' });
      }
      if (!providerResponse || providerResponse.provider !== 'midtrans' || providerResponse.state !== 'pending' ||
          providerResponse.environment !== 'sandbox' || typeof providerResponse.token !== 'string' ||
          providerResponse.token.length < 1 || providerResponse.token.length > 4096 ||
          !isSandboxRedirect(providerResponse.redirectUrl)) {
        await paymentIntents.markProviderRequestUncertain?.(created.intent.intentId);
        return res.status(503).json({ error: 'PAYMENT_PROVIDER_RESPONSE_INVALID' });
      }
      const persisted = await paymentIntents.attachProviderTransaction({
        intentId: created.intent.intentId,
        providerOrderId: created.intent.providerOrderId || created.intent.intentId,
        providerToken: providerResponse.token,
        redirectUrl: providerResponse.redirectUrl
      });
      if (!persisted) return res.status(503).json({ error: 'PAYMENT_INTENT_UNAVAILABLE' });
      return res.status(200).json(paymentRequestResponse({
        ...created.intent, state: 'pending', providerToken: providerResponse.token, redirectUrl: providerResponse.redirectUrl
      }));
    } catch {
      return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
    }
  };
}

export function calculateTrustedOrderTotal(order) {
  if (!order || !Array.isArray(order.items) || order.items.length < 1) throw new Error('INVALID_ORDER');
  let total = 0;
  for (const item of order.items) {
    if (!Number.isSafeInteger(item?.unitPriceIdr) || item.unitPriceIdr < 0 ||
        !Number.isSafeInteger(item?.quantity) || item.quantity < 1) throw new Error('INVALID_ORDER_LINE');
    const line = item.unitPriceIdr * item.quantity;
    total += line;
    if (!Number.isSafeInteger(line) || !Number.isSafeInteger(total)) throw new Error('ORDER_TOTAL_OUT_OF_RANGE');
  }
  return total;
}

function isApprovedPayee(payee) {
  return Boolean(payee && payee.status === 'approved' && payee.verificationStatus === 'verified' &&
    payee.featureScope === 'marketplace' && typeof payee.payeeId === 'string' && payee.payeeId &&
    typeof payee.merchantOfRecordId === 'string' && payee.merchantOfRecordId && payee.provider === 'midtrans');
}
function paymentRequestResponse(intent) {
  return { paymentIntentId: intent.intentId, paymentState: 'pending', provider: 'midtrans', token: intent.providerToken, redirectUrl: intent.redirectUrl };
}
function unavailableHandler(_req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
}
function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function isSandboxRedirect(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === 'https://app.sandbox.midtrans.com' && !url.username && !url.password;
  } catch { return false; }
}
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
