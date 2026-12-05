import { createHash, randomUUID } from 'node:crypto';
import { applyModuleFulfillmentInTx, getFulfillmentRefsAndSnaps } from './_fulfillment-adapters.js';
import { PAYMENT_STATES, isValidEngineTransition } from './_payment-engine.js';

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

const NON_PAYABLE_STATES = new Set([
  PAYMENT_STATES.PAID,
  PAYMENT_STATES.EXPIRED,
  PAYMENT_STATES.CANCELLED,
  PAYMENT_STATES.REFUND_PENDING,
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

function buildAuditEntry({ actorId, action, entityType, entityId, beforeData = null, afterData = null, now }) {
  return {
    auditId: `audit_pp_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
    actorId: actorId || null,
    action,
    entityType,
    entityId,
    beforeData,
    afterData,
    occurredAt: now
  };
}

export async function saveFxQuoteForOrder({ db, actor, orderId, quote, clock = () => new Date() }) {
  if (!actor?.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  const orderSnap = await db.collection('payment_orders').doc(orderId).get();
  const order = orderSnap.exists ? orderSnap.data() : null;
  if (!order) {
    throw Object.assign(new Error('Payment order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }
  if (order.userId !== actor.uid && actor.isAdmin !== true) {
    throw Object.assign(new Error('Forbidden access to payment order.'), { statusCode: 403, code: 'FORBIDDEN_ORDER_ACCESS' });
  }
  const now = clock().toISOString();
  const record = {
    ...quote,
    orderId,
    userId: actor.uid,
    createdAt: now
  };
  await db.collection('fx_quotes').doc(quote.quoteId).set(record);
  return record;
}

export async function initiatePayPalEngineCheckout({
  db,
  actor,
  orderId,
  quoteId,
  idempotencyKey,
  paypalClient,
  origin = 'https://www.bamboochain.id',
  returnPath = '/',
  clock = () => new Date()
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (!paypalClient?.configured) {
    throw Object.assign(new Error('PayPal checkout is not enabled or configured on server.'), {
      statusCode: 503,
      code: paypalClient?.errorCode || 'PAYPAL_NOT_CONFIGURED'
    });
  }
  if (typeof orderId !== 'string' || !orderId.trim()) {
    throw Object.assign(new Error('orderId is required.'), { statusCode: 422, code: 'INVALID_REQUEST' });
  }
  if (typeof quoteId !== 'string' || !quoteId.trim()) {
    throw Object.assign(new Error('Approved FX quoteId is required.'), { statusCode: 422, code: 'FX_QUOTE_REQUIRED' });
  }
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8) {
    throw Object.assign(new Error('Valid Idempotency-Key header is required.'), {
      statusCode: 422,
      code: 'IDEMPOTENCY_KEY_REQUIRED'
    });
  }

  const nowDate = clock();
  const now = nowDate.toISOString();

  const quoteSnap = await db.collection('fx_quotes').doc(quoteId.trim()).get();
  const quote = quoteSnap.exists ? quoteSnap.data() : null;
  if (!quote) {
    throw Object.assign(new Error('FX quote not found. Please request a fresh USD quote.'), {
      statusCode: 422,
      code: 'FX_QUOTE_NOT_FOUND'
    });
  }
  if (quote.userId !== actor.uid || quote.orderId !== orderId) {
    throw Object.assign(new Error('FX quote does not match order or user.'), {
      statusCode: 409,
      code: 'FX_QUOTE_MISMATCH'
    });
  }
  if (new Date(quote.quoteExpiresAt).getTime() <= nowDate.getTime()) {
    throw Object.assign(new Error('FX checkout quote has expired. Please review and confirm the updated USD amount.'), {
      statusCode: 409,
      code: 'FX_QUOTE_EXPIRED'
    });
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const idemDocId = hash(`paypal:${actor.uid}:${orderId}:${idempotencyKey.trim()}`);
  const idemRef = db.collection('payment_intent_idempotency').doc(idemDocId);
  const intentDocId = hash(`paypal:${orderId}`);
  const intentRef = db.collection('payment_intents').doc(intentDocId);

  const fxSnapshot = {
    quoteId: quote.quoteId,
    originalIdrAmount: quote.originalIdrAmount,
    convertedUsdAmount: quote.convertedUsdAmount,
    usdAmountString: quote.usdAmountString,
    currency: 'USD',
    exchangeRate: quote.exchangeRate,
    fxProvider: quote.fxProvider,
    fxProviderLabel: quote.fxProviderLabel,
    updateFrequency: quote.updateFrequency,
    providerTimestamp: quote.providerTimestamp,
    quotedAt: quote.quotedAt,
    quoteExpiresAt: quote.quoteExpiresAt,
    roundingPolicy: quote.roundingPolicy,
    serviceFeeUsd: quote.serviceFeeUsd || 0,
    snapshotCreatedAt: now
  };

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
    if (order.totalIdr !== quote.originalIdrAmount) {
      throw Object.assign(new Error('Order IDR total does not match FX quote.'), {
        statusCode: 409,
        code: 'FX_QUOTE_MISMATCH'
      });
    }

    const requestHash = hash(JSON.stringify({ orderId, totalIdr: order.totalIdr, usd: fxSnapshot.usdAmountString, provider: 'paypal' }));
    if (idemSnap.exists) {
      const idem = idemSnap.data();
      if (idem.requestHash !== requestHash) {
        throw Object.assign(new Error('Idempotency key reused for different payload.'), {
          statusCode: 409,
          code: 'IDEMPOTENCY_CONFLICT'
        });
      }
      const existingIntent = intentSnap.exists ? intentSnap.data() : null;
      if (existingIntent?.redirectUrl && existingIntent?.paypalOrderId) {
        return { reuse: true, order, intent: existingIntent };
      }
    }

    if (intentSnap.exists) {
      const existingIntent = intentSnap.data();
      if (existingIntent.state === 'pending' && existingIntent.redirectUrl && existingIntent.paypalOrderId) {
        return { reuse: true, order, intent: existingIntent };
      }
      if (existingIntent.state === 'creating') {
        throw Object.assign(new Error('PayPal checkout is already in progress for this order.'), {
          statusCode: 409,
          code: 'CHECKOUT_IN_PROGRESS'
        });
      }
    }

    const intentId = `pp_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const newIntent = {
      intentId,
      orderId,
      targetCollection: 'payment_orders',
      sourceModule: order.sourceModule,
      buyerUid: order.userId,
      amountMinor: order.totalIdr,
      currency: 'IDR',
      usdAmountString: fxSnapshot.usdAmountString,
      fxSnapshot,
      provider: 'paypal',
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
      paypalOrderId: prep.intent.paypalOrderId,
      provider: 'paypal',
      environment: paypalClient.environment,
      paymentStatus: prep.order.paymentStatus,
      fxSnapshot: prep.intent.fxSnapshot || prep.order.fxSnapshot,
      redirectUrl: prep.intent.redirectUrl
    };
  }

  const { order, intent } = prep;
  const safeOrigin = /^https:\/\//i.test(String(origin || '')) ? String(origin).replace(/\/+$/, '') : 'https://www.bamboochain.id';
  const cleanPath = typeof returnPath === 'string' && returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath : '/';
  const sep = cleanPath.includes('?') ? '&' : '?';
  const returnUrl = `${safeOrigin}${cleanPath}${sep}paymentOrderId=${encodeURIComponent(orderId)}&provider=paypal&paypalStatus=approved`;
  const cancelUrl = `${safeOrigin}${cleanPath}${sep}paymentOrderId=${encodeURIComponent(orderId)}&provider=paypal&paypalStatus=cancelled`;

  let ppRes;
  try {
    ppRes = await paypalClient.createOrder({
      referenceId: orderId,
      customId: orderId,
      description: `${order.productName} (${order.quantity}x)`,
      usdAmountString: fxSnapshot.usdAmountString,
      returnUrl,
      cancelUrl,
      requestId: intent.intentId
    });
  } catch (err) {
    await intentRef.set({
      ...intent,
      state: 'failed',
      errorCode: err.code || 'PAYPAL_ORDER_CREATE_FAILED',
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
      paypalOrderId: ppRes.paypalOrderId,
      providerOrderId: ppRes.paypalOrderId,
      redirectUrl: ppRes.approveUrl,
      updatedAt
    });
    tx.set(db.collection('payment_intent_ids').doc(hash(`paypal_oid:${ppRes.paypalOrderId}`)), {
      intentId: intent.intentId,
      orderId,
      paypalOrderId: ppRes.paypalOrderId,
      provider: 'paypal'
    });
    tx.set(orderRef, {
      ...curOrder,
      provider: 'paypal',
      orderNumber: ppRes.paypalOrderId,
      paypalOrderId: ppRes.paypalOrderId,
      fxSnapshot,
      paymentStatus: PAYMENT_STATES.PENDING,
      recordVersion: (curOrder.recordVersion || 1) + 1,
      updatedAt
    });
    tx.set(db.collection('provider_transactions').doc(intent.intentId), {
      providerTransactionRecordId: intent.intentId,
      intentId: intent.intentId,
      orderId,
      provider: 'paypal',
      environment: paypalClient.environment,
      providerOrderId: ppRes.paypalOrderId,
      providerState: ppRes.status || 'CREATED',
      currency: 'USD',
      usdAmountString: fxSnapshot.usdAmountString,
      amountMinor: order.totalIdr,
      fxSnapshot,
      createdAt: updatedAt,
      updatedAt
    });
    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'paypal.order_created',
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: curOrder.paymentStatus },
      afterData: { paymentStatus: PAYMENT_STATES.PENDING, paypalOrderId: ppRes.paypalOrderId, usdAmountString: fxSnapshot.usdAmountString, exchangeRate: fxSnapshot.exchangeRate },
      now: updatedAt
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  return {
    paymentIntentId: intent.intentId,
    orderId,
    paypalOrderId: ppRes.paypalOrderId,
    provider: 'paypal',
    environment: paypalClient.environment,
    paymentStatus: PAYMENT_STATES.PENDING,
    fxSnapshot,
    redirectUrl: ppRes.approveUrl
  };
}

function extractPayPalCaptureDetails(ppOrderData) {
  const pu = ppOrderData?.purchase_units?.[0] || {};
  const capture = pu?.payments?.captures?.[0] || {};
  return {
    paypalOrderId: ppOrderData?.id || null,
    orderStatus: String(ppOrderData?.status || '').toUpperCase(),
    customId: pu.custom_id || pu.reference_id || null,
    merchantId: pu.payee?.merchant_id || null,
    captureId: capture.id || null,
    captureStatus: String(capture.status || '').toUpperCase(),
    captureCurrency: capture.amount?.currency_code || pu.amount?.currency_code || null,
    captureValue: capture.amount?.value || pu.amount?.value || null,
    captureTimestamp: capture.create_time || capture.update_time || null
  };
}

export async function capturePayPalEngineOrder({
  db,
  actor,
  orderId,
  paypalOrderId = null,
  paypalClient,
  expectedMerchantId = process.env.PAYPAL_MERCHANT_ID || null,
  clock = () => new Date()
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (!paypalClient?.configured) {
    throw Object.assign(new Error('PayPal is not configured.'), { statusCode: 503, code: 'PAYPAL_NOT_CONFIGURED' });
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const orderSnap = await orderRef.get();
  const existingOrder = orderSnap.exists ? orderSnap.data() : null;
  if (!existingOrder) {
    throw Object.assign(new Error('Payment order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }
  if (existingOrder.userId !== actor.uid && actor.isAdmin !== true) {
    throw Object.assign(new Error('Forbidden access to payment order.'), { statusCode: 403, code: 'FORBIDDEN_ORDER_ACCESS' });
  }
  if (existingOrder.paymentStatus === PAYMENT_STATES.PAID) {
    return {
      orderId,
      provider: 'paypal',
      paypalOrderId: existingOrder.paypalOrderId,
      paypalCaptureId: existingOrder.paypalCaptureId,
      paymentStatus: existingOrder.paymentStatus,
      fulfillmentStatus: existingOrder.fulfillmentStatus,
      idempotentReplay: true
    };
  }

  const targetPayPalOrderId = paypalOrderId || existingOrder.paypalOrderId;
  if (!targetPayPalOrderId) {
    throw Object.assign(new Error('PayPal order ID is missing for this order.'), { statusCode: 422, code: 'PAYPAL_ORDER_MISSING' });
  }

  const capturedData = await paypalClient.captureOrder(targetPayPalOrderId, `cap_${orderId}`);
  const details = extractPayPalCaptureDetails(capturedData);

  if (details.customId && details.customId !== orderId) {
    throw Object.assign(new Error('PayPal order custom_id mismatch.'), { statusCode: 409, code: 'PAYPAL_ORDER_MISMATCH' });
  }
  if (expectedMerchantId && details.merchantId && details.merchantId !== expectedMerchantId) {
    throw Object.assign(new Error('PayPal merchant identity mismatch.'), { statusCode: 409, code: 'PAYPAL_MERCHANT_MISMATCH' });
  }
  const expectedUsd = existingOrder.fxSnapshot?.usdAmountString;
  if (details.captureCurrency !== 'USD' || (expectedUsd && details.captureValue !== expectedUsd)) {
    throw Object.assign(new Error('PayPal capture amount or currency mismatch.'), {
      statusCode: 409,
      code: 'PAYPAL_AMOUNT_MISMATCH'
    });
  }

  const targetState = details.captureStatus === 'COMPLETED'
    ? PAYMENT_STATES.PAID
    : details.captureStatus === 'PENDING'
      ? PAYMENT_STATES.PENDING
      : PAYMENT_STATES.FAILED;

  const now = clock().toISOString();
  const intentRef = db.collection('payment_intents').doc(hash(`paypal:${orderId}`));

  await db.runTransaction(async (tx) => {
    const curOrderSnap = await tx.get(orderRef);
    const curOrder = curOrderSnap.exists ? curOrderSnap.data() : existingOrder;
    if (!curOrder || !isValidEngineTransition(curOrder.paymentStatus, targetState)) return;
    if (curOrder.paymentStatus === PAYMENT_STATES.PAID) return;

    const curIntentSnap = await tx.get(intentRef);
    const curIntent = curIntentSnap.exists ? curIntentSnap.data() : null;
    const preloaded = await getFulfillmentRefsAndSnaps(tx, db, curOrder);

    let nextFulfillmentStatus = curOrder.fulfillmentStatus;
    if (targetState === PAYMENT_STATES.PAID && curOrder.fulfillmentStatus !== 'fulfilled') {
      applyModuleFulfillmentInTx(tx, { order: curOrder, preloaded, now });
      nextFulfillmentStatus = 'fulfilled';
    }

    if (curIntent) {
      tx.set(intentRef, {
        ...curIntent,
        state: targetState === PAYMENT_STATES.PAID ? 'paid' : targetState === PAYMENT_STATES.FAILED ? 'failed' : 'pending',
        paypalCaptureId: details.captureId || null,
        updatedAt: now
      });
      tx.set(db.collection('provider_transactions').doc(curIntent.intentId), {
        providerTransactionRecordId: curIntent.intentId,
        intentId: curIntent.intentId,
        orderId,
        provider: 'paypal',
        providerOrderId: targetPayPalOrderId,
        providerCaptureId: details.captureId || null,
        providerState: details.captureStatus || details.orderStatus,
        currency: 'USD',
        usdAmountString: details.captureValue,
        amountMinor: curOrder.totalIdr,
        updatedAt: now
      }, { merge: true });
    }

    tx.set(orderRef, {
      ...curOrder,
      provider: 'paypal',
      paypalOrderId: targetPayPalOrderId,
      paypalCaptureId: details.captureId || curOrder.paypalCaptureId || null,
      captureTimestamp: details.captureTimestamp || (targetState === PAYMENT_STATES.PAID ? now : null),
      paymentStatus: targetState,
      fulfillmentStatus: nextFulfillmentStatus,
      paidAt: targetState === PAYMENT_STATES.PAID ? (curOrder.paidAt || now) : curOrder.paidAt || null,
      recordVersion: (curOrder.recordVersion || 1) + 1,
      updatedAt: now
    });

    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: `paypal.capture_${targetState.toLowerCase()}`,
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: curOrder.paymentStatus },
      afterData: { paymentStatus: targetState, paypalCaptureId: details.captureId, fulfillmentStatus: nextFulfillmentStatus },
      now
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  const finalSnap = await orderRef.get();
  const finalOrder = finalSnap.exists ? finalSnap.data() : existingOrder;
  return {
    orderId,
    provider: 'paypal',
    paypalOrderId: targetPayPalOrderId,
    paypalCaptureId: finalOrder.paypalCaptureId || details.captureId || null,
    paymentStatus: finalOrder.paymentStatus,
    fulfillmentStatus: finalOrder.fulfillmentStatus,
    captureTimestamp: finalOrder.captureTimestamp || null,
    fxSnapshot: finalOrder.fxSnapshot || null
  };
}

export async function processPayPalWebhook({
  db,
  headers = {},
  body = {},
  paypalClient,
  expectedMerchantId = process.env.PAYPAL_MERCHANT_ID || null,
  clock = () => new Date()
}) {
  if (!paypalClient?.configured) {
    throw Object.assign(new Error('PayPal not configured.'), { statusCode: 503, code: 'PAYPAL_NOT_CONFIGURED' });
  }

  const verified = await paypalClient.verifyWebhookSignature({ headers, webhookEvent: body });
  if (!verified) {
    throw Object.assign(new Error('Invalid PayPal webhook signature.'), {
      statusCode: 401,
      code: 'INVALID_PAYPAL_WEBHOOK'
    });
  }

  const eventId = String(body?.id || '').trim();
  const eventType = String(body?.event_type || '').trim().toUpperCase();
  const resource = body?.resource || {};
  const now = clock().toISOString();

  if (!eventId) {
    throw Object.assign(new Error('Missing PayPal webhook event id.'), { statusCode: 422, code: 'INVALID_WEBHOOK_EVENT' });
  }

  const webhookDocId = `paypal_${hash(eventId)}`;
  const webhookRef = db.collection('webhook_events').doc(webhookDocId);
  const existingWh = await webhookRef.get();
  if (existingWh.exists) {
    return { outcome: 'duplicate', eventId, eventType };
  }

  // Resolve orderId from custom_id or supplementary_data.related_ids.order_id
  let orderId = resource?.custom_id || resource?.purchase_units?.[0]?.custom_id || resource?.purchase_units?.[0]?.reference_id || null;
  const relatedPayPalOrderId = resource?.supplementary_data?.related_ids?.order_id || (eventType.startsWith('CHECKOUT.ORDER.') ? resource?.id : null);

  if (!orderId && relatedPayPalOrderId) {
    const idxSnap = await db.collection('payment_intent_ids').doc(hash(`paypal_oid:${relatedPayPalOrderId}`)).get();
    if (idxSnap.exists) orderId = idxSnap.data()?.orderId || null;
  }

  if (!orderId) {
    await webhookRef.set({ eventId, eventType, provider: 'paypal', outcome: 'unmatched_order', receivedAt: now });
    return { outcome: 'unmatched_order', eventId, eventType };
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const outcome = await db.runTransaction(async (tx) => {
    const whSnap = await tx.get(webhookRef);
    if (whSnap.exists) return { outcome: 'duplicate' };

    const orderSnap = await tx.get(orderRef);
    const order = orderSnap.exists ? orderSnap.data() : null;
    if (!order) {
      tx.set(webhookRef, { eventId, eventType, orderId, provider: 'paypal', outcome: 'order_not_found', receivedAt: now });
      return { outcome: 'order_not_found' };
    }

    if (expectedMerchantId && resource?.payee?.merchant_id && resource.payee.merchant_id !== expectedMerchantId) {
      throw Object.assign(new Error('PayPal webhook merchant mismatch.'), { statusCode: 409, code: 'PAYPAL_MERCHANT_MISMATCH' });
    }

    const resCurrency = resource?.amount?.currency_code || resource?.purchase_units?.[0]?.amount?.currency_code;
    const resValue = resource?.amount?.value || resource?.purchase_units?.[0]?.amount?.value;
    if (resCurrency && resCurrency !== 'USD') {
      throw Object.assign(new Error('PayPal webhook currency mismatch.'), { statusCode: 409, code: 'PAYPAL_CURRENCY_MISMATCH' });
    }
    if (resValue && order.fxSnapshot?.usdAmountString && resValue !== order.fxSnapshot.usdAmountString) {
      throw Object.assign(new Error('PayPal webhook amount mismatch.'), { statusCode: 409, code: 'PAYPAL_AMOUNT_MISMATCH' });
    }

    let targetState = order.paymentStatus;
    if (eventType === 'PAYMENT.CAPTURE.COMPLETED') targetState = PAYMENT_STATES.PAID;
    else if (eventType === 'PAYMENT.CAPTURE.PENDING') targetState = PAYMENT_STATES.PENDING;
    else if (eventType === 'PAYMENT.CAPTURE.DENIED') targetState = PAYMENT_STATES.FAILED;
    else if (eventType === 'PAYMENT.CAPTURE.REFUNDED') targetState = PAYMENT_STATES.REFUNDED;
    else if (eventType === 'PAYMENT.CAPTURE.REVERSED') targetState = PAYMENT_STATES.REFUNDED;
    else if (eventType === 'CHECKOUT.ORDER.APPROVED') targetState = order.paymentStatus === PAYMENT_STATES.PAID ? PAYMENT_STATES.PAID : PAYMENT_STATES.PENDING;

    let nextFulfillmentStatus = order.fulfillmentStatus;
    if (targetState === PAYMENT_STATES.PAID && isValidEngineTransition(order.paymentStatus, targetState)) {
      if (order.fulfillmentStatus !== 'fulfilled') {
        const preloaded = await getFulfillmentRefsAndSnaps(tx, db, order);
        applyModuleFulfillmentInTx(tx, { order, preloaded, now });
        nextFulfillmentStatus = 'fulfilled';
      }
    }

    const nextRefundStatus = (eventType === 'PAYMENT.CAPTURE.REFUNDED' || eventType === 'PAYMENT.CAPTURE.REVERSED')
      ? 'refunded'
      : order.refundStatus || null;

    if (isValidEngineTransition(order.paymentStatus, targetState)) {
      tx.set(orderRef, {
        ...order,
        paypalCaptureId: (eventType.startsWith('PAYMENT.CAPTURE.') ? resource?.id : order.paypalCaptureId) || order.paypalCaptureId || null,
        captureTimestamp: targetState === PAYMENT_STATES.PAID ? (order.captureTimestamp || resource?.create_time || now) : (order.captureTimestamp || null),
        paymentStatus: targetState,
        fulfillmentStatus: nextFulfillmentStatus,
        ...(nextRefundStatus ? { refundStatus: nextRefundStatus } : {}),
        paidAt: targetState === PAYMENT_STATES.PAID ? (order.paidAt || now) : (order.paidAt || null),
        recordVersion: (order.recordVersion || 1) + 1,
        updatedAt: now
      });
    }

    tx.set(webhookRef, {
      eventId,
      eventType,
      orderId,
      provider: 'paypal',
      signatureVerified: true,
      targetState,
      receivedAt: now
    });

    const audit = buildAuditEntry({
      actorId: 'paypal_webhook',
      action: `paypal.webhook.${eventType.toLowerCase()}`,
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: order.paymentStatus },
      afterData: { paymentStatus: targetState, fulfillmentStatus: nextFulfillmentStatus },
      now
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);

    return { outcome: 'processed', orderId, paymentStatus: targetState, fulfillmentStatus: nextFulfillmentStatus };
  });

  return { eventId, eventType, ...outcome };
}

export async function refundPayPalEngineOrder({
  db,
  actor,
  orderId,
  usdAmountString = null,
  reason = 'Customer refund requested',
  paypalClient,
  clock = () => new Date()
}) {
  if (!actor?.uid || actor.isAdmin !== true) {
    throw Object.assign(new Error('Admin authorization required for refunds.'), { statusCode: 403, code: 'ADMIN_REQUIRED' });
  }
  if (!paypalClient?.configured) {
    throw Object.assign(new Error('PayPal is not configured.'), { statusCode: 503, code: 'PAYPAL_NOT_CONFIGURED' });
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const orderSnap = await orderRef.get();
  const order = orderSnap.exists ? orderSnap.data() : null;
  if (!order) {
    throw Object.assign(new Error('Payment order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }
  if (order.provider !== 'paypal' || !order.paypalCaptureId) {
    throw Object.assign(new Error('Order is not a captured PayPal transaction.'), { statusCode: 422, code: 'NOT_PAYPAL_CAPTURED' });
  }
  if (order.paymentStatus !== PAYMENT_STATES.PAID) {
    throw Object.assign(new Error('Only PAID orders can be refunded.'), { statusCode: 409, code: 'ORDER_NOT_REFUNDABLE' });
  }

  const ppRefund = await paypalClient.refundCapture({
    captureId: order.paypalCaptureId,
    usdAmountString,
    noteToPayer: reason,
    requestId: `ref_${orderId}_${Date.now()}`
  });

  const now = clock().toISOString();
  const isPartial = Boolean(usdAmountString && order.fxSnapshot?.usdAmountString && Number(usdAmountString) < Number(order.fxSnapshot.usdAmountString));
  const nextState = isPartial ? PAYMENT_STATES.PARTIALLY_REFUNDED : PAYMENT_STATES.REFUNDED;
  const refundId = ppRefund.id || `ppref_${randomUUID().replaceAll('-', '').slice(0, 16)}`;

  await db.runTransaction(async (tx) => {
    tx.set(db.collection('payment_refunds').doc(refundId), {
      refundId,
      orderId,
      provider: 'paypal',
      paypalCaptureId: order.paypalCaptureId,
      usdAmountString: usdAmountString || order.fxSnapshot?.usdAmountString || null,
      currency: 'USD',
      reason,
      status: ppRefund.status || 'COMPLETED',
      actorId: actor.uid,
      createdAt: now
    });
    tx.set(orderRef, {
      ...order,
      paymentStatus: nextState,
      refundStatus: isPartial ? 'partially_refunded' : 'refunded',
      refundId,
      recordVersion: (order.recordVersion || 1) + 1,
      updatedAt: now
    });
    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'paypal.refund_processed',
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: order.paymentStatus },
      afterData: { paymentStatus: nextState, refundId },
      now
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  return { refundId, orderId, paymentStatus: nextState, status: ppRefund.status || 'COMPLETED' };
}
