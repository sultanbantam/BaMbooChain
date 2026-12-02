import { createHash, randomUUID } from 'node:crypto';
import { verifyDokuWebhookSignature } from './_doku-client.js';
import { applyModuleFulfillmentInTx, getFulfillmentRefsAndSnaps } from './_fulfillment-adapters.js';
import { isValidEngineTransition, mapDokuToEngineState, PAYMENT_STATES } from './_payment-engine.js';

export const SHIPPING_RATES_IDR = Object.freeze({
  pickup: 0,
  jne_reg: 15000,
  jnt_ez: 16000,
  sicepat_halu: 10000
});

const YSNJ_VENDOR_NAMES = new Set([
  'admin',
  'admin_yayasan',
  'ysnj',
  'yayasan sabumi nusantara jaya',
  'sultanbantam'
]);

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');
const isSupportedDokuEnvironment = (env) => env === 'sandbox' || env === 'production';

const stableJson = (obj) => {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableJson).join(',')}]`;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`;
};

export function isYsnjOwnedProduct(product) {
  if (!product || typeof product !== 'object') return false;
  if (product.merchantType === 'third_party') return false;
  if (product.merchantType === 'ysnj' || product.isYsnjProduct === true) return true;
  const vendor = String(product.vendor || '').trim().toLowerCase();
  const shopId = String(product.shopId || '').trim().toLowerCase();
  return YSNJ_VENDOR_NAMES.has(vendor) || YSNJ_VENDOR_NAMES.has(shopId);
}

export function resolveServerShippingCostIdr(shippingMethod) {
  const key = String(shippingMethod || 'pickup').trim();
  if (!Object.prototype.hasOwnProperty.call(SHIPPING_RATES_IDR, key)) {
    throw Object.assign(new Error(`Unsupported shipping method: ${key}`), {
      statusCode: 422,
      code: 'INVALID_SHIPPING_METHOD'
    });
  }
  return { shippingMethod: key, shippingCostIdr: SHIPPING_RATES_IDR[key] };
}

export function calculateTrustedDokuOrderTotal(order) {
  if (!order || !Array.isArray(order.items) || order.items.length < 1) {
    throw Object.assign(new Error('Order must contain at least one item.'), { statusCode: 422, code: 'INVALID_ORDER' });
  }
  let subtotalIdr = 0;
  for (const item of order.items) {
    if (!Number.isSafeInteger(item?.unitPriceIdr) || item.unitPriceIdr < 1 ||
        !Number.isSafeInteger(item?.quantity) || item.quantity < 1) {
      throw Object.assign(new Error('Invalid order line item.'), { statusCode: 422, code: 'INVALID_ORDER_LINE' });
    }
    const line = item.unitPriceIdr * item.quantity;
    subtotalIdr += line;
  }
  const shippingCostIdr = Number.isSafeInteger(order.shippingCostIdr) ? order.shippingCostIdr : 0;
  const discountIdr = Number.isSafeInteger(order.discountIdr) ? order.discountIdr : 0;
  if (shippingCostIdr < 0 || discountIdr < 0) {
    throw Object.assign(new Error('Invalid shipping or discount amount.'), { statusCode: 422, code: 'INVALID_ORDER_AMOUNTS' });
  }
  const totalIdr = subtotalIdr + shippingCostIdr - discountIdr;
  if (!Number.isSafeInteger(totalIdr) || totalIdr < 1) {
    throw Object.assign(new Error('Order total must be positive.'), { statusCode: 422, code: 'ORDER_TOTAL_INVALID' });
  }
  return { subtotalIdr, shippingCostIdr, discountIdr, totalIdr };
}

export function mapDokuTransactionState(dokuStatus) {
  const s = String(dokuStatus || '').trim().toUpperCase();
  if (s === 'SUCCESS') return 'paid';
  if (s === 'FAILED') return 'failed';
  if (s === 'EXPIRED') return 'expired';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'cancelled';
  return 'pending';
}

export async function createDokuOrder({
  db,
  actor,
  body = {},
  clock = () => new Date(),
  idGenerator = () => `ord_${randomUUID().replaceAll('-', '').slice(0, 20)}`
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    throw Object.assign(new Error('Order must include 1 to 50 items.'), { statusCode: 422, code: 'INVALID_ITEMS' });
  }

  const normalizedItems = rawItems.map((entry) => {
    const productId = String(entry?.productId || entry?.id || '').trim();
    const quantity = Number(entry?.quantity ?? entry?.qty);
    if (!productId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
      throw Object.assign(new Error('Invalid productId or quantity.'), { statusCode: 422, code: 'INVALID_ORDER_LINE' });
    }
    return { productId, quantity };
  });

  const { shippingMethod, shippingCostIdr } = resolveServerShippingCostIdr(body.shippingMethod);
  const now = clock().toISOString();
  const orderId = idGenerator();
  const orderRef = db.collection('marketplace_orders').doc(orderId);
  const auditRef = db.collection('marketplace_audit_events').doc(`audit_ord_${orderId}`);

  return db.runTransaction(async (tx) => {
    const resolvedItems = [];
    let subtotalIdr = 0;

    for (const item of normalizedItems) {
      const prodRef = db.collection('marketplace_products').doc(item.productId);
      const prodSnap = await tx.get(prodRef);
      if (!prodSnap.exists) {
        throw Object.assign(new Error(`Product not found: ${item.productId}`), {
          statusCode: 404,
          code: 'PRODUCT_NOT_FOUND'
        });
      }
      const product = prodSnap.data() || {};
      if (!isYsnjOwnedProduct(product)) {
        throw Object.assign(
          new Error('Third-party merchant products are not enabled for DOKU Checkout yet.'),
          { statusCode: 403, code: 'THIRD_PARTY_MERCHANT_NOT_ENABLED' }
        );
      }

      const unitPriceIdr = Number(product.priceIdr);
      if (!Number.isSafeInteger(unitPriceIdr) || unitPriceIdr < 1) {
        throw Object.assign(new Error(`Invalid server price for product: ${item.productId}`), {
          statusCode: 409,
          code: 'PRODUCT_PRICE_INVALID'
        });
      }

      if (product.stock !== undefined && product.stock !== null) {
        const availableStock = Number(product.stock);
        if (!Number.isSafeInteger(availableStock) || availableStock < item.quantity) {
          throw Object.assign(new Error(`Insufficient stock for product: ${item.productId}`), {
            statusCode: 409,
            code: 'INSUFFICIENT_STOCK'
          });
        }
        tx.update(prodRef, { stock: availableStock - item.quantity });
      }

      const lineTotalIdr = unitPriceIdr * item.quantity;
      subtotalIdr += lineTotalIdr;
      resolvedItems.push({
        productId: item.productId,
        name: String(product.name || 'Produk YSNJ'),
        unitPriceIdr,
        quantity: item.quantity,
        lineTotalIdr,
        vendor: String(product.vendor || 'admin_yayasan'),
        merchantType: 'ysnj'
      });
    }

    const discountIdr = 0;
    const totalIdr = subtotalIdr + shippingCostIdr - discountIdr;

    if (body.clientTotalIdr !== undefined && Number(body.clientTotalIdr) !== totalIdr) {
      throw Object.assign(new Error('Submitted total does not match authoritative server calculation.'), {
        statusCode: 409,
        code: 'PRICE_TAMPERING_DETECTED'
      });
    }

    const orderDoc = {
      orderId,
      id: orderId,
      buyerUid: actor.uid,
      userId: actor.uid,
      userName: actor.username || actor.name || actor.email || 'Buyer',
      items: resolvedItems,
      subtotalIdr,
      shippingMethod,
      shippingCostIdr,
      discountIdr,
      totalIdr,
      currency: 'IDR',
      shippingAddress: typeof body.shippingAddress === 'object' && body.shippingAddress ? body.shippingAddress : {},
      paymentMethod: 'doku',
      provider: 'doku',
      merchantType: 'ysnj',
      merchantOfRecordId: 'ysnj_official',
      orderState: 'submitted',
      paymentState: 'not_started',
      status: 'pending',
      recordVersion: 1,
      createdAt: now,
      updatedAt: now
    };

    tx.set(orderRef, orderDoc);
    tx.set(auditRef, {
      auditId: `audit_ord_${orderId}`,
      eventType: 'order.created',
      actorType: 'buyer',
      actorUid: actor.uid,
      provider: 'doku',
      orderId,
      totalIdr,
      occurredAt: now
    });

    return orderDoc;
  });
}

export async function createDokuCharge({
  db,
  actor,
  orderId,
  idempotencyKey,
  dokuClient,
  origin = 'https://www.bamboochain.id',
  clock = () => new Date(),
  idGenerator = () => `doku_${randomUUID().replaceAll('-', '').slice(0, 20)}`
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (!dokuClient?.configured || !isSupportedDokuEnvironment(dokuClient.environment)) {
    throw Object.assign(new Error('DOKU payment gateway is not configured on server.'), {
      statusCode: 503,
      code: dokuClient?.errorCode || 'DOKU_NOT_CONFIGURED'
    });
  }
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
    throw Object.assign(new Error('Invalid orderId.'), { statusCode: 422, code: 'INVALID_REQUEST' });
  }
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)) {
    throw Object.assign(new Error('Valid Idempotency-Key header is required.'), {
      statusCode: 422,
      code: 'IDEMPOTENCY_KEY_REQUIRED'
    });
  }

  const now = clock().toISOString();
  const intentRef = db.collection('payment_intents').doc(hash(orderId));
  const idemRef = db.collection('payment_intent_idempotency').doc(hash(`${actor.uid}:${orderId}:${idempotencyKey}`));
  const orderRef = db.collection('marketplace_orders').doc(orderId);

  const txResult = await db.runTransaction(async (tx) => {
    const priorKeySnap = await tx.get(idemRef);
    if (priorKeySnap.exists) {
      const priorIntentSnap = await tx.get(intentRef);
      if (!priorIntentSnap.exists) {
        throw Object.assign(new Error('Idempotency state corrupt.'), { statusCode: 409, code: 'IDEMPOTENCY_STATE_CORRUPT' });
      }
      return { intent: priorIntentSnap.data(), created: false, order: (await tx.get(orderRef)).data() };
    }

    const orderSnap = await tx.get(orderRef);
    const order = orderSnap.exists ? orderSnap.data() : null;
    if (!order || order.buyerUid !== actor.uid) {
      throw Object.assign(new Error('Order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
    }
    if (order.merchantType !== 'ysnj') {
      throw Object.assign(new Error('Only YSNJ-owned products are permitted in Phase 1.'), {
        statusCode: 403,
        code: 'THIRD_PARTY_MERCHANT_NOT_ENABLED'
      });
    }
    if (order.orderState !== 'submitted' || !['not_started', 'pending'].includes(order.paymentState) || order.currency !== 'IDR') {
      throw Object.assign(new Error('Order is not in a payable state.'), { statusCode: 409, code: 'ORDER_NOT_PAYABLE' });
    }

    const { totalIdr } = calculateTrustedDokuOrderTotal(order);
    if (order.totalIdr !== totalIdr) {
      throw Object.assign(new Error('Order total integrity mismatch.'), { statusCode: 409, code: 'ORDER_TOTAL_INVALID' });
    }

    const requestHash = hash(stableJson({ orderId, totalIdr, buyerUid: actor.uid, provider: 'doku' }));
    const existingIntentSnap = await tx.get(intentRef);
    if (existingIntentSnap.exists) {
      const existing = existingIntentSnap.data();
      if (existing.requestHash !== requestHash) {
        throw Object.assign(new Error('Payment intent conflict.'), { statusCode: 409, code: 'PAYMENT_INTENT_CONFLICT' });
      }
      tx.set(idemRef, { requestHash, intentId: existing.intentId, createdAt: now });
      return { intent: existing, created: false, order };
    }

    const intentId = idGenerator();
    const invoiceNumber = `INV-${intentId}`.slice(0, 64);
    const intent = {
      intentId,
      orderId,
      buyerUid: actor.uid,
      merchantOfRecordId: 'ysnj_official',
      amountMinor: totalIdr,
      currency: 'IDR',
      provider: 'doku',
      providerOrderId: invoiceNumber,
      state: 'provider_request_pending',
      requestHash,
      createdAt: now,
      updatedAt: now
    };

    tx.set(intentRef, intent);
    tx.set(db.collection('payment_intent_ids').doc(hash(invoiceNumber)), { orderId, intentId });
    tx.set(idemRef, { requestHash, intentId, createdAt: now });
    tx.set(db.collection('marketplace_audit_events').doc(`audit_pi_${intentId}`), {
      auditId: `audit_pi_${intentId}`,
      eventType: 'payment_intent.created',
      actorType: 'buyer',
      actorUid: actor.uid,
      provider: 'doku',
      orderId,
      intentId,
      occurredAt: now
    });

    return { intent, created: true, order };
  });

  const { intent, created, order } = txResult;
  if (!created) {
    if (intent.state === 'pending' && intent.redirectUrl) {
      return {
        paymentIntentId: intent.intentId,
        orderId: intent.orderId,
        invoiceNumber: intent.providerOrderId,
        paymentState: 'pending',
        provider: 'doku',
        redirectUrl: intent.redirectUrl
      };
    }
    throw Object.assign(new Error('Existing payment intent requires status inquiry.'), {
      statusCode: 409,
      code: 'PAYMENT_REQUIRES_STATUS_INQUIRY'
    });
  }

  const safeOrigin = /^https?:\/\//i.test(origin) ? origin.replace(/\/+$/, '') : 'https://www.bamboochain.id';
  const callbackUrl = `${safeOrigin}/#/bamboochain/marketplace?dokuOrderId=${encodeURIComponent(orderId)}&dokuStatus=return`;
  const callbackUrlCancel = `${safeOrigin}/#/bamboochain/marketplace?dokuOrderId=${encodeURIComponent(orderId)}&dokuStatus=cancel`;

  const providerRes = await dokuClient.createCheckoutPayment({
    invoiceNumber: intent.providerOrderId,
    amountIdr: intent.amountMinor,
    customer: {
      uid: actor.uid,
      name: actor.name || actor.username || 'Pelanggan BaMbooChain',
      email: actor.email || 'customer@bamboochain.id'
    },
    items: order.items,
    shippingCostIdr: order.shippingCostIdr || 0,
    shippingMethod: order.shippingMethod || 'pickup',
    callbackUrl,
    callbackUrlCancel
  });

  await db.runTransaction(async (tx) => {
    const curIntentSnap = await tx.get(intentRef);
    const curOrderSnap = await tx.get(orderRef);
    const curIntent = curIntentSnap.data();
    const curOrder = curOrderSnap.data();
    if (!curIntent || !curOrder) return;

    const updatedAt = clock().toISOString();
    tx.set(intentRef, {
      ...curIntent,
      state: 'pending',
      providerToken: providerRes.providerToken,
      redirectUrl: providerRes.redirectUrl,
      updatedAt
    });
    tx.set(orderRef, {
      ...curOrder,
      paymentState: 'pending',
      invoiceNumber: intent.providerOrderId,
      recordVersion: (curOrder.recordVersion || 1) + 1,
      updatedAt
    });
    tx.set(db.collection('provider_transactions').doc(intent.intentId), {
      providerTransactionRecordId: intent.intentId,
      intentId: intent.intentId,
      provider: 'doku',
      providerOrderId: intent.providerOrderId,
      providerState: 'pending',
      currency: 'IDR',
      amountMinor: intent.amountMinor,
      createdAt: updatedAt,
      updatedAt
    });
  });

  return {
    paymentIntentId: intent.intentId,
    orderId,
    invoiceNumber: intent.providerOrderId,
    paymentState: 'pending',
    provider: 'doku',
    redirectUrl: providerRes.redirectUrl
  };
}

export async function processDokuNotification({
  db,
  headers,
  rawBody,
  body,
  requestTarget = '/api/payment/doku-notification',
  dokuClient,
  clock = () => new Date()
}) {
  if (!dokuClient?.configured || !isSupportedDokuEnvironment(dokuClient.environment)) {
    throw Object.assign(new Error('DOKU notification handler unavailable.'), {
      statusCode: 503,
      code: 'DOKU_NOTIFICATION_UNAVAILABLE'
    });
  }

  const rawPayload = Buffer.isBuffer(rawBody)
    ? rawBody
    : typeof rawBody === 'string'
      ? rawBody
      : JSON.stringify(body ?? {});
  const validSig = verifyDokuWebhookSignature({
    headers,
    rawBody: rawPayload,
    requestTarget,
    clientId: dokuClient.clientId,
    secretKey: dokuClient.secretKey
  });
  if (!validSig) {
    throw Object.assign(new Error('Invalid DOKU webhook signature.'), {
      statusCode: 401,
      code: 'INVALID_PROVIDER_NOTIFICATION'
    });
  }

  const invoiceNumber = String(body?.order?.invoice_number || '').trim();
  const notifiedAmount = Number(body?.order?.amount ?? 0);
  if (!invoiceNumber || !Number.isFinite(notifiedAmount) || notifiedAmount < 1) {
    throw Object.assign(new Error('Invalid DOKU notification payload.'), {
      statusCode: 400,
      code: 'INVALID_NOTIFICATION_PAYLOAD'
    });
  }

  // Independent status inquiry to DOKU before transitioning state
  const inquiry = await dokuClient.getOrderStatus({ invoiceNumber });
  if (!inquiry || inquiry.provider !== 'doku' || inquiry.invoiceNumber !== invoiceNumber) {
    throw Object.assign(new Error('DOKU status inquiry mismatch.'), {
      statusCode: 503,
      code: 'PROVIDER_STATUS_UNAVAILABLE'
    });
  }

  const requestIdHeader = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === 'request-id')?.[1] || '';
  const eventKey = hash(stableJson({
    provider: 'doku',
    invoiceNumber,
    transactionStatus: inquiry.transactionStatus,
    amountIdr: inquiry.amountIdr,
    requestId: String(requestIdHeader)
  }));

  const eventRef = db.collection('webhook_events').doc(eventKey);
  const indexRef = db.collection('payment_intent_ids').doc(hash(invoiceNumber));

  return db.runTransaction(async (tx) => {
    const existingEventSnap = await tx.get(eventRef);
    if (existingEventSnap.exists) {
      return { outcome: 'duplicate', paymentState: existingEventSnap.data()?.paymentState || null };
    }

    const indexSnap = await tx.get(indexRef);
    const index = indexSnap.exists ? indexSnap.data() : null;
    if (!index || !index.orderId || !index.intentId) {
      throw Object.assign(new Error('Payment intent not found for invoice.'), {
        statusCode: 404,
        code: 'PAYMENT_INTENT_NOT_FOUND'
      });
    }

    const isEngineOrder = index.targetCollection === 'payment_orders';
    const intentRef = db.collection('payment_intents').doc(hash(index.orderId));
    const orderRef = db.collection(isEngineOrder ? 'payment_orders' : 'marketplace_orders').doc(index.orderId);
    const providerTxRef = db.collection('provider_transactions').doc(index.intentId);

    const [intentSnap, orderSnap, providerTxSnap] = await Promise.all([
      tx.get(intentRef),
      tx.get(orderRef),
      tx.get(providerTxRef)
    ]);

    const intent = intentSnap.exists ? intentSnap.data() : null;
    const order = orderSnap.exists ? orderSnap.data() : null;
    const providerTx = providerTxSnap.exists ? providerTxSnap.data() : null;

    if (!intent || !order || intent.provider !== 'doku' || intent.providerOrderId !== invoiceNumber) {
      throw Object.assign(new Error('Payment record mismatch.'), { statusCode: 409, code: 'PAYMENT_RECORD_MISMATCH' });
    }
    const notifiedCurrency = body?.order?.currency ? String(body.order.currency).toUpperCase() : 'IDR';
    if (intent.currency !== 'IDR' || order.currency !== 'IDR' || notifiedCurrency !== 'IDR') {
      throw Object.assign(new Error('Unsupported payment currency.'), { statusCode: 409, code: 'PAYMENT_CURRENCY_MISMATCH' });
    }
    if (inquiry.amountIdr !== intent.amountMinor || order.totalIdr !== inquiry.amountIdr || notifiedAmount !== inquiry.amountIdr) {
      throw Object.assign(new Error('Payment amount mismatch.'), { statusCode: 409, code: 'PAYMENT_AMOUNT_MISMATCH' });
    }

    const now = clock().toISOString();

    if (isEngineOrder) {
      const targetEngineState = mapDokuToEngineState(inquiry.transactionStatus);
      const currentEngineState = order.paymentStatus;
      const validTransition = isValidEngineTransition(currentEngineState, targetEngineState);
      const stale = !validTransition || (currentEngineState === PAYMENT_STATES.PAID && targetEngineState !== PAYMENT_STATES.PAID);
      const nextEngineState = stale ? currentEngineState : targetEngineState;
      const preloadedFulfillment = !stale && nextEngineState === PAYMENT_STATES.PAID
        ? await getFulfillmentRefsAndSnaps(tx, db, order)
        : null;

      if (!stale) {
        let nextFulfillmentStatus = order.fulfillmentStatus || 'pending';
        if (nextEngineState === PAYMENT_STATES.PAID) {
          const fRes = applyModuleFulfillmentInTx(tx, { order, preloaded: preloadedFulfillment, now });
          if (fRes.fulfilled) nextFulfillmentStatus = 'fulfilled';
        }
        tx.set(intentRef, {
          ...intent,
          state: nextEngineState.toLowerCase(),
          providerTransactionId: inquiry.originalRequestId || intent.providerTransactionId || null,
          updatedAt: now
        });
        if (currentEngineState !== nextEngineState || order.fulfillmentStatus !== nextFulfillmentStatus) {
          tx.set(orderRef, {
            ...order,
            paymentStatus: nextEngineState,
            fulfillmentStatus: nextFulfillmentStatus,
            paidAt: nextEngineState === PAYMENT_STATES.PAID ? (order.paidAt || now) : (order.paidAt || null),
            recordVersion: (order.recordVersion || 1) + 1,
            updatedAt: now
          });
        }
        if (providerTx) {
          tx.set(providerTxRef, {
            ...providerTx,
            providerTransactionId: inquiry.originalRequestId || providerTx.providerTransactionId || null,
            providerState: inquiry.transactionStatus,
            updatedAt: now
          });
        }
      }

      const normalizedState = nextEngineState.toLowerCase();
      tx.set(eventRef, {
        webhookEventId: eventKey,
        provider: 'doku',
        targetCollection: 'payment_orders',
        invoiceNumber,
        orderId: index.orderId,
        intentId: intent.intentId,
        transactionStatus: inquiry.transactionStatus,
        paymentState: normalizedState,
        signatureVerified: true,
        statusInquiryVerified: true,
        processingState: stale ? 'ignored_stale' : 'processed',
        receivedAt: now
      });

      const engAuditId = `audit_wh_${eventKey}`;
      tx.set(db.collection('payment_audit_logs').doc(engAuditId), {
        auditId: engAuditId,
        actorId: null,
        action: stale ? 'payment.notification.ignored_stale' : 'payment.notification.processed',
        entityType: 'payment_orders',
        entityId: index.orderId,
        beforeData: { paymentStatus: currentEngineState },
        afterData: { paymentStatus: nextEngineState },
        occurredAt: now
      });

      return { outcome: stale ? 'ignored_stale' : 'processed', paymentState: normalizedState, paymentStatus: nextEngineState, orderId: index.orderId };
    }

    const targetState = mapDokuTransactionState(inquiry.transactionStatus);
    const currentState = order.paymentState;
    const stale = currentState === 'paid' && targetState !== 'paid';
    const nextState = stale ? currentState : targetState;

    if (!stale) {
      tx.set(intentRef, {
        ...intent,
        state: nextState,
        providerTransactionId: inquiry.originalRequestId || intent.providerTransactionId || null,
        updatedAt: now
      });
      if (currentState !== nextState) {
        tx.set(orderRef, {
          ...order,
          paymentState: nextState,
          status: nextState === 'paid' ? 'paid' : nextState,
          paidAt: nextState === 'paid' ? (order.paidAt || now) : (order.paidAt || null),
          recordVersion: (order.recordVersion || 1) + 1,
          updatedAt: now
        });
      }
      if (providerTx) {
        tx.set(providerTxRef, {
          ...providerTx,
          providerTransactionId: inquiry.originalRequestId || providerTx.providerTransactionId || null,
          providerState: inquiry.transactionStatus,
          updatedAt: now
        });
      }
    }

    tx.set(eventRef, {
      webhookEventId: eventKey,
      provider: 'doku',
      invoiceNumber,
      orderId: index.orderId,
      intentId: intent.intentId,
      transactionStatus: inquiry.transactionStatus,
      paymentState: nextState,
      signatureVerified: true,
      statusInquiryVerified: true,
      processingState: stale ? 'ignored_stale' : 'processed',
      receivedAt: now
    });

    tx.set(db.collection('marketplace_audit_events').doc(`audit_wh_${eventKey}`), {
      auditId: `audit_wh_${eventKey}`,
      eventType: stale ? 'payment.notification.ignored_stale' : 'payment.notification.processed',
      actorType: 'provider',
      actorUid: null,
      provider: 'doku',
      orderId: index.orderId,
      intentId: intent.intentId,
      paymentState: nextState,
      occurredAt: now
    });

    return { outcome: stale ? 'ignored_stale' : 'processed', paymentState: nextState, orderId: index.orderId };
  });
}

export async function getDokuOrderStatus({
  db,
  actor,
  orderId,
  dokuClient = null,
  clock = () => new Date()
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (typeof orderId !== 'string' || !orderId.trim()) {
    throw Object.assign(new Error('orderId is required.'), { statusCode: 422, code: 'INVALID_REQUEST' });
  }
  const orderRef = db.collection('marketplace_orders').doc(orderId);
  const orderSnap = await orderRef.get();
  let order = orderSnap.exists ? orderSnap.data() : null;
  if (!order || order.buyerUid !== actor.uid) {
    throw Object.assign(new Error('Order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }

  let inquiryStatus = null;
  if (order.paymentState === 'pending' && order.invoiceNumber && dokuClient?.configured && isSupportedDokuEnvironment(dokuClient.environment)) {
    try {
      const inquiry = await dokuClient.getOrderStatus({ invoiceNumber: order.invoiceNumber });
      inquiryStatus = inquiry?.transactionStatus || null;
      if (inquiry && inquiry.invoiceNumber === order.invoiceNumber && inquiry.amountIdr === order.totalIdr) {
        const targetState = mapDokuTransactionState(inquiry.transactionStatus);
        if (targetState !== 'pending') {
          const now = clock().toISOString();
          const intentRef = db.collection('payment_intents').doc(hash(orderId));
          const indexSnap = await db.collection('payment_intent_ids').doc(hash(order.invoiceNumber)).get();
          const intentId = indexSnap.exists ? indexSnap.data()?.intentId : null;
          const providerTxRef = intentId ? db.collection('provider_transactions').doc(intentId) : null;

          const auditId = `audit_inq_${hash(`${orderId}:${inquiry.transactionStatus}`)}`;
          const auditRef = db.collection('marketplace_audit_events').doc(auditId);

          await db.runTransaction(async (tx) => {
            const curOrderSnap = await tx.get(orderRef);
            const curOrder = curOrderSnap.exists ? curOrderSnap.data() : null;
            if (!curOrder || curOrder.paymentState === 'paid') return;

            const curIntentSnap = await tx.get(intentRef);
            const curIntent = curIntentSnap.exists ? curIntentSnap.data() : null;
            const curProviderTxSnap = providerTxRef ? await tx.get(providerTxRef) : null;
            const curProviderTx = curProviderTxSnap?.exists ? curProviderTxSnap.data() : null;
            const curAuditSnap = await tx.get(auditRef);

            if (curIntent) {
              tx.set(intentRef, {
                ...curIntent,
                state: targetState,
                providerTransactionId: inquiry.originalRequestId || curIntent.providerTransactionId || null,
                updatedAt: now
              });
            }
            tx.set(orderRef, {
              ...curOrder,
              paymentState: targetState,
              status: targetState === 'paid' ? 'paid' : targetState,
              paidAt: targetState === 'paid' ? (curOrder.paidAt || now) : (curOrder.paidAt || null),
              recordVersion: (curOrder.recordVersion || 1) + 1,
              updatedAt: now
            });
            if (curProviderTx && providerTxRef) {
              tx.set(providerTxRef, {
                ...curProviderTx,
                providerTransactionId: inquiry.originalRequestId || curProviderTx.providerTransactionId || null,
                providerState: inquiry.transactionStatus,
                updatedAt: now
              });
            }
            if (!curAuditSnap.exists) {
              tx.set(auditRef, {
                auditId,
                eventType: 'payment.status_inquiry.synced',
                actorType: 'system',
                actorUid: actor.uid,
                provider: 'doku',
                orderId,
                intentId: intentId || null,
                paymentState: targetState,
                occurredAt: now
              });
            }
          });

          const refreshedSnap = await orderRef.get();
          if (refreshedSnap.exists) order = refreshedSnap.data();
        }
      }
    } catch {
      // Keep authoritative Firestore state if upstream inquiry is temporarily unavailable
    }
  }

  return {
    orderId,
    status: order.status,
    paymentState: order.paymentState || 'pending',
    totalIdr: order.totalIdr,
    invoiceNumber: order.invoiceNumber || null,
    provider: order.provider || 'doku',
    ...(inquiryStatus ? { inquiryStatus } : {})
  };
}
