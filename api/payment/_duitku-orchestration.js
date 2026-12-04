import { createHash, randomUUID } from 'node:crypto';
import { applyModuleFulfillmentInTx, getFulfillmentRefsAndSnaps } from './_fulfillment-adapters.js';

const PAYMENT_STATES = Object.freeze({
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED'
});

const TERMINAL_REFUND_STATES = new Set([
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

function isValidEngineTransition(currentState, targetState) {
  if (TERMINAL_REFUND_STATES.has(currentState)) return false;
  if (currentState === PAYMENT_STATES.PAID && targetState !== PAYMENT_STATES.PAID) {
    return (
      targetState === PAYMENT_STATES.REFUND_PENDING ||
      targetState === PAYMENT_STATES.REFUNDED ||
      targetState === PAYMENT_STATES.PARTIALLY_REFUNDED
    );
  }
  return true;
}

const NON_PAYABLE_STATES = new Set([
  PAYMENT_STATES.PAID,
  PAYMENT_STATES.EXPIRED,
  PAYMENT_STATES.CANCELLED,
  PAYMENT_STATES.REFUND_PENDING,
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

function buildAuditEntry({ actorId, action, entityType, entityId, beforeData = null, afterData = null, now }) {
  return {
    auditId: `audit_dk_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
    actorId: actorId || null,
    action,
    entityType,
    entityId,
    beforeData,
    afterData,
    occurredAt: now
  };
}

export function mapDuitkuCodeToEngineState(code) {
  const s = String(code ?? '').trim();
  if (s === '00') return PAYMENT_STATES.PAID;
  if (s === '01') return PAYMENT_STATES.PENDING;
  return PAYMENT_STATES.FAILED;
}

export async function initiateDuitkuEngineCheckout({
  db,
  actor,
  orderId,
  idempotencyKey,
  duitkuClient,
  origin = 'https://www.bamboochain.id',
  returnPath = '/',
  paymentMethod = '',
  clock = () => new Date()
}) {
  if (!duitkuClient?.configured) {
    throw Object.assign(new Error('Duitku checkout is not enabled or configured on server.'), {
      statusCode: 503,
      code: duitkuClient?.errorCode || 'DUITKU_DISABLED'
    });
  }
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (!orderId || typeof orderId !== 'string') {
    throw Object.assign(new Error('orderId is required.'), { statusCode: 422, code: 'INVALID_ORDER_ID' });
  }
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw Object.assign(new Error('Idempotency-Key header is required.'), { statusCode: 400, code: 'IDEMPOTENCY_KEY_REQUIRED' });
  }

  const now = clock().toISOString();
  const orderRef = db.collection('payment_orders').doc(orderId);
  const idemDocId = hash(`duitku:${actor.uid}:${orderId}:${idempotencyKey.trim()}`);
  const idemRef = db.collection('payment_intent_idempotency').doc(idemDocId);
  const intentDocId = hash(`duitku:${orderId}`);
  const intentRef = db.collection('payment_intents').doc(intentDocId);

  const prep = await db.runTransaction(async (tx) => {
    const [orderSnap, idemSnap, intentSnap] = await Promise.all([
      tx.get(orderRef),
      tx.get(idemRef),
      tx.get(intentRef)
    ]);

    const order = orderSnap.exists ? orderSnap.data() : null;
    if (!order) {
      throw Object.assign(new Error('Payment order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
    }
    if (order.userId !== actor.uid && actor.isAdmin !== true) {
      throw Object.assign(new Error('Forbidden access to payment order.'), { statusCode: 403, code: 'FORBIDDEN_ORDER_ACCESS' });
    }
    if (NON_PAYABLE_STATES.has(order.paymentStatus)) {
      throw Object.assign(new Error(`Order cannot be paid in state: ${order.paymentStatus}`), {
        statusCode: 409,
        code: 'ORDER_NOT_PAYABLE'
      });
    }

    const requestHash = hash(JSON.stringify({ orderId, totalIdr: order.totalIdr, provider: 'duitku', paymentMethod: paymentMethod || '' }));
    if (idemSnap.exists) {
      const idem = idemSnap.data();
      if (idem.requestHash !== requestHash) {
        throw Object.assign(new Error('Idempotency key reused for different payload.'), {
          statusCode: 409,
          code: 'IDEMPOTENCY_CONFLICT'
        });
      }
      const existingIntent = intentSnap.exists ? intentSnap.data() : null;
      if (existingIntent?.redirectUrl) {
        return { reuse: true, order, intent: existingIntent };
      }
    }

    if (intentSnap.exists) {
      const existingIntent = intentSnap.data();
      if (existingIntent.state === 'pending' && existingIntent.redirectUrl) {
        return { reuse: true, order, intent: existingIntent };
      }
      if (existingIntent.state === 'creating') {
        throw Object.assign(new Error('Duitku checkout is already in progress for this order.'), {
          statusCode: 409,
          code: 'CHECKOUT_IN_PROGRESS'
        });
      }
    }

    const intentId = `dk_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const newIntent = {
      intentId,
      orderId,
      targetCollection: 'payment_orders',
      sourceModule: order.sourceModule,
      buyerUid: actor.uid,
      amountMinor: order.totalIdr,
      currency: 'IDR',
      provider: 'duitku',
      state: 'creating',
      requestHash,
      createdAt: now,
      updatedAt: now
    };

    tx.set(intentRef, newIntent);
    tx.set(idemRef, { intentId, requestHash, createdAt: now });
    return { reuse: false, order, intent: newIntent };
  });

  if (prep.reuse) {
    return {
      paymentIntentId: prep.intent.intentId,
      orderId,
      merchantOrderId: orderId,
      reference: prep.intent.duitkuReference || null,
      provider: 'duitku',
      environment: duitkuClient.environment,
      paymentStatus: prep.order.paymentStatus,
      redirectUrl: prep.intent.redirectUrl
    };
  }

  const { order, intent } = prep;
  const safeOrigin = /^https:\/\//i.test(String(origin || '')) ? String(origin).replace(/\/+$/, '') : 'https://www.bamboochain.id';
  const cleanPath = typeof returnPath === 'string' && returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath : '/';
  const sep = cleanPath.includes('?') ? '&' : '?';
  const callbackUrl = `${safeOrigin}/api/payment/duitku-notification`;
  const returnUrl = `${safeOrigin}${cleanPath}${sep}paymentOrderId=${encodeURIComponent(orderId)}&provider=duitku`;

  let dkRes;
  try {
    dkRes = await duitkuClient.createInvoice({
      paymentAmount: order.totalIdr,
      merchantOrderId: orderId,
      productDetails: `${order.productName} (${order.quantity}x)`,
      email: actor.email || 'pelanggan@bamboochain.id',
      customerVaName: actor.displayName || actor.username || 'Pelanggan BaMbooChain',
      callbackUrl,
      returnUrl,
      expiryPeriod: 60,
      paymentMethod
    });
  } catch (err) {
    await intentRef.set({
      ...intent,
      state: 'failed',
      errorMessage: err.message,
      updatedAt: clock().toISOString()
    });
    throw err;
  }

  const updatedAt = clock().toISOString();
  await db.runTransaction(async (tx) => {
    const curOrderSnap = await tx.get(orderRef);
    const curOrder = curOrderSnap.exists ? curOrderSnap.data() : order;
    tx.set(intentRef, {
      ...intent,
      state: 'pending',
      duitkuReference: dkRes.reference || null,
      merchantOrderId: orderId,
      redirectUrl: dkRes.paymentUrl,
      updatedAt
    });
    if (dkRes.reference) {
      tx.set(db.collection('payment_intent_ids').doc(hash(`duitku_ref:${dkRes.reference}`)), {
        intentId: intent.intentId,
        orderId,
        duitkuReference: dkRes.reference,
        provider: 'duitku'
      });
    }
    tx.set(orderRef, {
      ...curOrder,
      provider: 'duitku',
      orderNumber: dkRes.reference || orderId,
      duitkuReference: dkRes.reference || null,
      merchantOrderId: orderId,
      paymentStatus: PAYMENT_STATES.PENDING,
      recordVersion: (curOrder.recordVersion || 1) + 1,
      updatedAt
    });
    tx.set(db.collection('provider_transactions').doc(intent.intentId), {
      providerTransactionRecordId: intent.intentId,
      intentId: intent.intentId,
      orderId,
      provider: 'duitku',
      environment: duitkuClient.environment,
      providerOrderId: dkRes.reference || orderId,
      merchantOrderId: orderId,
      providerState: 'PENDING',
      currency: 'IDR',
      amountMinor: order.totalIdr,
      createdAt: updatedAt,
      updatedAt
    });
    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'duitku.invoice_created',
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: curOrder.paymentStatus },
      afterData: { paymentStatus: PAYMENT_STATES.PENDING, duitkuReference: dkRes.reference || null, totalIdr: order.totalIdr },
      now: updatedAt
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  return {
    paymentIntentId: intent.intentId,
    orderId,
    merchantOrderId: orderId,
    reference: dkRes.reference || null,
    provider: 'duitku',
    environment: duitkuClient.environment,
    paymentStatus: PAYMENT_STATES.PENDING,
    redirectUrl: dkRes.paymentUrl
  };
}

export async function processDuitkuNotification({
  db,
  body = {},
  duitkuClient,
  clock = () => new Date()
}) {
  if (!duitkuClient?.configured) {
    throw Object.assign(new Error('Duitku not configured.'), { statusCode: 503, code: 'DUITKU_NOT_CONFIGURED' });
  }

  const merchantCode = String(body?.merchantCode ?? '').trim();
  const amountRaw = String(body?.amount ?? '').trim();
  const merchantOrderId = String(body?.merchantOrderId ?? '').trim();
  const resultCode = String(body?.resultCode ?? '').trim();
  const reference = String(body?.reference ?? '').trim() || null;
  const paymentCode = String(body?.paymentCode ?? '').trim() || null;
  const signature = String(body?.signature ?? '').trim();
  const now = clock().toISOString();

  if (!duitkuClient.verifyCallbackSignature({ merchantCode, amount: amountRaw, merchantOrderId, signature })) {
    throw Object.assign(new Error('Invalid Duitku callback signature.'), {
      statusCode: 401,
      code: 'INVALID_DUITKU_SIGNATURE'
    });
  }

  if (merchantCode !== duitkuClient.merchantCode) {
    throw Object.assign(new Error('Duitku merchantCode mismatch.'), {
      statusCode: 409,
      code: 'DUITKU_MERCHANT_MISMATCH'
    });
  }

  if (!merchantOrderId) {
    throw Object.assign(new Error('Missing merchantOrderId in Duitku callback.'), {
      statusCode: 422,
      code: 'INVALID_DUITKU_CALLBACK'
    });
  }

  const webhookKey = `${merchantOrderId}:${reference || ''}:${resultCode}`;
  const webhookDocId = `duitku_${hash(webhookKey)}`;
  const webhookRef = db.collection('webhook_events').doc(webhookDocId);
  const existingWh = await webhookRef.get();
  if (existingWh.exists) {
    return { outcome: 'duplicate', merchantOrderId, reference, resultCode };
  }

  const orderRef = db.collection('payment_orders').doc(merchantOrderId);
  const result = await db.runTransaction(async (tx) => {
    const whSnap = await tx.get(webhookRef);
    if (whSnap.exists) {
      return { outcome: 'duplicate', merchantOrderId, reference, resultCode };
    }

    const orderSnap = await tx.get(orderRef);
    const order = orderSnap.exists ? orderSnap.data() : null;
    if (!order) {
      tx.set(webhookRef, {
        eventId: webhookDocId,
        provider: 'duitku',
        merchantOrderId,
        reference,
        resultCode,
        outcome: 'order_not_found',
        receivedAt: now
      });
      return { outcome: 'order_not_found', merchantOrderId, reference, resultCode };
    }

    const parsedAmount = Number(amountRaw);
    if (!Number.isFinite(parsedAmount) || parsedAmount !== Number(order.totalIdr)) {
      throw Object.assign(new Error('Duitku callback amount mismatch.'), {
        statusCode: 409,
        code: 'DUITKU_AMOUNT_MISMATCH'
      });
    }

    const targetState = mapDuitkuCodeToEngineState(resultCode);
    const preloaded = await getFulfillmentRefsAndSnaps(tx, db, order);
    const canTransition = isValidEngineTransition(order.paymentStatus, targetState);

    let fulfillmentStatus = order.fulfillmentStatus || 'pending';
    let paidAt = order.paidAt || null;

    if (canTransition && targetState === PAYMENT_STATES.PAID) {
      if (!paidAt) paidAt = now;
      if (fulfillmentStatus !== 'fulfilled') {
        const fulfilled = applyModuleFulfillmentInTx(tx, { order, preloaded, now });
        if (fulfilled?.fulfilled) fulfillmentStatus = 'fulfilled';
      }
    }

    const nextPaymentStatus = canTransition ? targetState : order.paymentStatus;
    tx.set(orderRef, {
      ...order,
      provider: 'duitku',
      duitkuReference: reference || order.duitkuReference || null,
      duitkuPaymentCode: paymentCode || order.duitkuPaymentCode || null,
      paymentStatus: nextPaymentStatus,
      fulfillmentStatus,
      paidAt,
      recordVersion: (order.recordVersion || 1) + 1,
      updatedAt: now
    });

    const intentRef = db.collection('payment_intents').doc(hash(`duitku:${merchantOrderId}`));
    tx.set(intentRef, {
      orderId: merchantOrderId,
      provider: 'duitku',
      duitkuReference: reference || order.duitkuReference || null,
      state: nextPaymentStatus === PAYMENT_STATES.PAID ? 'succeeded' : nextPaymentStatus === PAYMENT_STATES.FAILED ? 'failed' : 'pending',
      updatedAt: now
    }, { merge: true });

    tx.set(webhookRef, {
      eventId: webhookDocId,
      provider: 'duitku',
      merchantOrderId,
      reference,
      resultCode,
      paymentCode,
      amount: parsedAmount,
      outcome: 'processed',
      receivedAt: now
    });

    const audit = buildAuditEntry({
      actorId: 'duitku_callback',
      action: `duitku.callback_${nextPaymentStatus.toLowerCase()}`,
      entityType: 'payment_orders',
      entityId: merchantOrderId,
      beforeData: { paymentStatus: order.paymentStatus, fulfillmentStatus: order.fulfillmentStatus },
      afterData: { paymentStatus: nextPaymentStatus, fulfillmentStatus, reference, resultCode },
      now
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);

    return {
      outcome: 'processed',
      merchantOrderId,
      reference,
      resultCode,
      paymentStatus: nextPaymentStatus,
      fulfillmentStatus
    };
  });

  return result;
}

export async function syncDuitkuOrderStatus({ db, order, duitkuClient, clock = () => new Date() }) {
  if (!duitkuClient?.configured || !order?.orderId) return order;
  const st = await duitkuClient.getTransactionStatus({ merchantOrderId: order.orderId });
  const targetState = mapDuitkuCodeToEngineState(st.statusCode);
  if (targetState === order.paymentStatus) return order;

  const now = clock().toISOString();
  const orderRef = db.collection('payment_orders').doc(order.orderId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    const cur = snap.exists ? snap.data() : order;
    if (!isValidEngineTransition(cur.paymentStatus, targetState)) return cur;

    const preloaded = await getFulfillmentRefsAndSnaps(tx, db, cur);
    let fulfillmentStatus = cur.fulfillmentStatus || 'pending';
    let paidAt = cur.paidAt || null;

    if (targetState === PAYMENT_STATES.PAID) {
      if (st.amount !== null && Number(st.amount) !== Number(cur.totalIdr)) {
        return cur;
      }
      if (!paidAt) paidAt = now;
      if (fulfillmentStatus !== 'fulfilled') {
        const fulfilled = applyModuleFulfillmentInTx(tx, { order: cur, preloaded, now });
        if (fulfilled?.fulfilled) fulfillmentStatus = 'fulfilled';
      }
    }

    const updated = {
      ...cur,
      duitkuReference: st.reference || cur.duitkuReference || null,
      paymentStatus: targetState,
      fulfillmentStatus,
      paidAt,
      recordVersion: (cur.recordVersion || 1) + 1,
      updatedAt: now
    };
    tx.set(orderRef, updated);
    return updated;
  });
}
