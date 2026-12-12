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

const NON_PAYABLE_STATES = new Set([
  PAYMENT_STATES.PAID,
  PAYMENT_STATES.EXPIRED,
  PAYMENT_STATES.CANCELLED,
  PAYMENT_STATES.REFUND_PENDING,
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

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

function buildAuditEntry({ actorId, action, entityType, entityId, beforeData = null, afterData = null, now }) {
  return {
    auditId: `audit_ipm_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
    actorId: actorId || null,
    action,
    entityType,
    entityId,
    beforeData,
    afterData,
    occurredAt: now
  };
}

/**
 * Maps iPaymu status / status_code values to Payment Engine states.
 */
export function mapIpaymuStatusToEngineState(status, statusCode) {
  const s = String(status ?? '').trim().toLowerCase();
  const code = String(statusCode ?? '').trim();

  if (s === 'berhasil' || s === 'settled' || s === 'paid' || code === '1') {
    return PAYMENT_STATES.PAID;
  }
  if (s === 'pending' || code === '0') {
    return PAYMENT_STATES.PENDING;
  }
  if (s === 'expired' || s === 'kadaluarsa' || code === '-2') {
    return PAYMENT_STATES.EXPIRED;
  }
  if (s === 'batal' || s === 'canceled' || s === 'cancelled') {
    return PAYMENT_STATES.CANCELLED;
  }
  if (s === 'refund' || code === '6') {
    return PAYMENT_STATES.REFUNDED;
  }
  return PAYMENT_STATES.FAILED;
}

export async function initiateIpaymuEngineCheckout({
  db,
  actor,
  orderId,
  idempotencyKey,
  ipaymuClient,
  origin = 'https://www.bamboochain.id',
  returnPath = '/',
  clock = () => new Date()
}) {
  if (!ipaymuClient?.configured) {
    throw Object.assign(new Error('iPaymu checkout is not configured on server.'), {
      statusCode: 503,
      code: ipaymuClient?.errorCode || 'IPAYMU_NOT_CONFIGURED'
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
  const idemDocId = hash(`ipaymu:${actor.uid}:${orderId}:${idempotencyKey.trim()}`);
  const idemRef = db.collection('payment_intent_idempotency').doc(idemDocId);
  const intentDocId = hash(`ipaymu:${orderId}`);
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

    const requestHash = hash(JSON.stringify({ orderId, totalIdr: order.totalIdr, provider: 'ipaymu' }));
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
    }

    tx.set(intentRef, {
      intentId: intentDocId,
      orderId,
      userId: actor.uid,
      provider: 'ipaymu',
      state: 'creating',
      amountIdr: order.totalIdr,
      createdAt: now,
      updatedAt: now
    }, { merge: true });

    tx.set(idemRef, {
      idempotencyKey: idempotencyKey.trim(),
      requestHash,
      orderId,
      provider: 'ipaymu',
      createdAt: now
    });

    return { reuse: false, order };
  });

  if (prep.reuse) {
    return {
      success: true,
      reused: true,
      orderId,
      provider: 'ipaymu',
      redirectUrl: prep.intent.redirectUrl,
      sessionId: prep.intent.sessionId || null,
      totalIdr: prep.order.totalIdr
    };
  }

  const order = prep.order;
  const cleanPath = String(returnPath || '/').startsWith('/') ? returnPath : `/${returnPath}`;
  const separator = cleanPath.includes('?') ? '&' : '?';
  const returnUrl = `${origin}/#${cleanPath}${separator}ipaymu_order=${encodeURIComponent(orderId)}`;
  const notifyUrl = `${origin}/api/payment/ipaymu-webhook`;

  let created;
  try {
    created = await ipaymuClient.createPayment({
      referenceId: orderId,
      productName: order.productName || order.productId,
      amountIdr: order.totalIdr,
      quantity: order.quantity || 1,
      returnUrl,
      notifyUrl,
      cancelUrl: returnUrl,
      buyerName: actor.name || actor.email || 'Pelanggan BambooChain',
      buyerEmail: actor.email || 'sabuminusantarajaya@gmail.com',
      buyerPhone: actor.phone || '08174139994'
    });
  } catch (err) {
    await intentRef.set({
      state: 'failed',
      errorMessage: err.message,
      updatedAt: clock().toISOString()
    }, { merge: true });
    throw err;
  }

  const updatedAt = clock().toISOString();
  await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    const latestOrder = orderSnap.exists ? orderSnap.data() : null;
    if (latestOrder && latestOrder.paymentStatus === PAYMENT_STATES.CREATED) {
      tx.update(orderRef, {
        paymentStatus: PAYMENT_STATES.PENDING,
        activeProvider: 'ipaymu',
        ipaymuSessionId: created.sessionId || null,
        updatedAt
      });
    }
    tx.set(intentRef, {
      state: 'pending',
      sessionId: created.sessionId || null,
      redirectUrl: created.redirectUrl,
      updatedAt
    }, { merge: true });
    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'IPAYMU_CHECKOUT_INITIATED',
      entityType: 'payment_order',
      entityId: orderId,
      afterData: { sessionId: created.sessionId, totalIdr: order.totalIdr },
      now: updatedAt
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  return {
    success: true,
    reused: false,
    orderId,
    provider: 'ipaymu',
    sessionId: created.sessionId,
    redirectUrl: created.redirectUrl,
    totalIdr: order.totalIdr
  };
}

export async function processIpaymuWebhook({
  db,
  payload,
  ipaymuClient,
  clock = () => new Date()
}) {
  if (!ipaymuClient?.configured) {
    throw Object.assign(new Error('iPaymu is not configured on server.'), {
      statusCode: 503,
      code: 'IPAYMU_NOT_CONFIGURED'
    });
  }

  const orderId = String(payload?.reference_id || payload?.referenceId || '').trim();
  const trxId = String(payload?.trx_id || payload?.trxId || '').trim();
  const sid = String(payload?.sid || payload?.sessionId || '').trim();

  if (!orderId) {
    throw Object.assign(new Error('Missing reference_id in iPaymu webhook.'), {
      statusCode: 400,
      code: 'MISSING_REFERENCE_ID'
    });
  }
  if (!trxId) {
    throw Object.assign(new Error('Missing trx_id in iPaymu webhook.'), {
      statusCode: 400,
      code: 'MISSING_TRANSACTION_ID'
    });
  }

  // Fail-closed verification: always verify transaction status directly with iPaymu API
  const verifiedTx = await ipaymuClient.checkTransaction({ transactionId: trxId });
  const verifiedOrderId = String(verifiedTx?.ReferenceId || verifiedTx?.reference_id || orderId).trim();
  if (verifiedOrderId !== orderId) {
    throw Object.assign(new Error('ReferenceId mismatch during iPaymu verification.'), {
      statusCode: 400,
      code: 'REFERENCE_MISMATCH'
    });
  }

  const targetState = mapIpaymuStatusToEngineState(
    verifiedTx?.StatusDesc || verifiedTx?.status || payload?.status,
    verifiedTx?.Status ?? payload?.status_code
  );
  const verifiedAmount = Number(verifiedTx?.Amount ?? verifiedTx?.SubTotal ?? 0);

  const now = clock().toISOString();
  const orderRef = db.collection('payment_orders').doc(orderId);
  const webhookEventId = hash(`ipaymu:${orderId}:${trxId}:${targetState}`);
  const webhookRef = db.collection('payment_webhook_events').doc(webhookEventId);

  const outcome = await db.runTransaction(async (tx) => {
    const [orderSnap, webhookSnap] = await Promise.all([
      tx.get(orderRef),
      tx.get(webhookRef)
    ]);

    if (webhookSnap.exists) {
      return { duplicate: true, orderId, targetState };
    }
    if (!orderSnap.exists) {
      throw Object.assign(new Error(`Payment order not found: ${orderId}`), {
        statusCode: 404,
        code: 'ORDER_NOT_FOUND'
      });
    }

    const order = orderSnap.data();
    if (verifiedAmount > 0 && Math.abs(verifiedAmount - Number(order.totalIdr)) > 1) {
      throw Object.assign(new Error('Amount mismatch between order and iPaymu transaction.'), {
        statusCode: 400,
        code: 'AMOUNT_MISMATCH'
      });
    }

    if (!isValidEngineTransition(order.paymentStatus, targetState)) {
      tx.set(webhookRef, {
        eventId: webhookEventId,
        provider: 'ipaymu',
        orderId,
        trxId,
        sid,
        targetState,
        ignored: true,
        reason: `Invalid transition from ${order.paymentStatus} to ${targetState}`,
        receivedAt: now
      });
      return { duplicate: false, ignored: true, orderId, currentState: order.paymentStatus };
    }

    let fulfillment = { fulfilled: false };
    if (targetState === PAYMENT_STATES.PAID) {
      const preloaded = await getFulfillmentRefsAndSnaps(tx, db, order);
      fulfillment = applyModuleFulfillmentInTx(tx, { order, preloaded, now });
    }

    tx.update(orderRef, {
      paymentStatus: targetState,
      activeProvider: 'ipaymu',
      ipaymuTrxId: trxId,
      ipaymuSessionId: sid || order.ipaymuSessionId || null,
      ...(targetState === PAYMENT_STATES.PAID && !order.paidAt ? { paidAt: now } : {}),
      ...(fulfillment.fulfilled ? { fulfillmentStatus: 'fulfilled', fulfilledAt: now } : {}),
      updatedAt: now
    });

    tx.set(webhookRef, {
      eventId: webhookEventId,
      provider: 'ipaymu',
      orderId,
      trxId,
      sid,
      targetState,
      verifiedAmount,
      receivedAt: now
    });

    const audit = buildAuditEntry({
      actorId: 'ipaymu_webhook',
      action: `IPAYMU_WEBHOOK_${targetState}`,
      entityType: 'payment_order',
      entityId: orderId,
      beforeData: { paymentStatus: order.paymentStatus },
      afterData: { paymentStatus: targetState, trxId },
      now
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);

    return { duplicate: false, ignored: false, orderId, targetState, fulfillment };
  });

  return { success: true, ...outcome };
}
