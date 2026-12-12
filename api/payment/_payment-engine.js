import { createHash, randomUUID } from 'node:crypto';
import { applyModuleFulfillmentInTx, getFulfillmentRefsAndSnaps } from './_fulfillment-adapters.js';
import { syncDuitkuOrderStatus } from './_duitku-orchestration.js';
import {
  buildShippingItemsFromProducts,
  fetchBiteshipRates,
  resolveBiteshipConfig,
  validateIndonesianPostalCode
} from '../shipping/_biteship.js';

export const PAYMENT_STATES = Object.freeze({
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

export const ALLOWED_ENGINE_MODULES = new Set([
  'marketplace',
  'events',
  'cibarani_booking',
  'cibarani_products',
  'academy',
  'boomboom',
  'b2b_preorder',
  'data_tools',
  'plantation',
  'token_wallet',
  'bambupedia',
  'cibarani_guano',
  'bangunin',
  'build'
]);

const MODULE_DEFAULT_PRODUCTS = Object.freeze({
  'DATA-TOOLS-PRO': { moduleCode: 'data_tools', name: 'Akses Data Tools & Dataset Bambu Pro', priceIdr: 50000 },
  'PLANTATION-ADOPT-1': { moduleCode: 'plantation', name: 'Adopsi & Tanam 1 Bibit Bambu', priceIdr: 100000 },
  'PLANTATION-ADOPT-5': { moduleCode: 'plantation', name: 'Paket Kebun 5 Rumpun Bambu', priceIdr: 125000 },
  'BMC-TOPUP-100': { moduleCode: 'token_wallet', name: 'Paket Ekosistem 100 BMC', priceIdr: 50000 },
  'BMC-TOPUP-500': { moduleCode: 'token_wallet', name: 'Paket Ekosistem 500 BMC', priceIdr: 250000 },
  'BAMBUPEDIA-PRO': { moduleCode: 'bambupedia', name: 'Akses Riset Bambupedia & BambuBot Pro', priceIdr: 35000 },
  'GUANO-CIPOR-5KG': { moduleCode: 'cibarani_guano', name: 'Pupuk Organik Cibarani Guano 5 Kg', priceIdr: 75000 },
  'GUANO-CIPOR-25KG': { moduleCode: 'cibarani_guano', name: 'Pupuk Organik Cibarani Guano 25 Kg', priceIdr: 325000 },
  'BANGUNIN-CONSULT': { moduleCode: 'bangunin', name: 'Konsultasi & RAB BangunIn Konstruksi Bambu', priceIdr: 150000 },
  'BUILD-DESIGN-PKG': { moduleCode: 'build', name: 'Paket Desain & Pra-Konstruksi Bambu', priceIdr: 250000 },
  'PKG-WEEKEND-01': { moduleCode: 'cibarani_booking', name: 'Paket Wisata Edukasi Cibarani Weekend', priceIdr: 1000000 },
  'CBR-PROD-01': { moduleCode: 'cibarani_products', name: 'Produk Kerajinan & Olahan Bambu Cibarani', priceIdr: 150000 },
  'BOOMBOOM-PASS-01': { moduleCode: 'boomboom', name: 'Voucher Perjalanan BoomBoom Mobility', priceIdr: 25000 }
});

const NON_PAYABLE_STATES = new Set([
  PAYMENT_STATES.PAID,
  PAYMENT_STATES.EXPIRED,
  PAYMENT_STATES.CANCELLED,
  PAYMENT_STATES.REFUND_PENDING,
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

const TERMINAL_REFUND_STATES = new Set([
  PAYMENT_STATES.REFUNDED,
  PAYMENT_STATES.PARTIALLY_REFUNDED
]);

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

const stableJson = (obj) => {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableJson).join(',')}]`;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`;
};

const isSupportedDokuEnv = (env) => env === 'sandbox' || env === 'production';

export function mapDokuToEngineState(dokuStatus) {
  const s = String(dokuStatus || '').trim().toUpperCase();
  if (s === 'SUCCESS') return PAYMENT_STATES.PAID;
  if (s === 'FAILED') return PAYMENT_STATES.FAILED;
  if (s === 'EXPIRED') return PAYMENT_STATES.EXPIRED;
  if (s === 'CANCELLED' || s === 'CANCELED') return PAYMENT_STATES.CANCELLED;
  return PAYMENT_STATES.PENDING;
}

export function isValidEngineTransition(currentState, targetState) {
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
  const auditId = `audit_eng_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
  return {
    auditId,
    actorId: actorId || null,
    action,
    entityType,
    entityId,
    beforeData,
    afterData,
    occurredAt: now
  };
}

export async function createEngineOrder({
  db,
  actor,
  body = {},
  biteshipRatesFn = fetchBiteshipRates,
  biteshipConfig = resolveBiteshipConfig(),
  clock = () => new Date(),
  idGenerator = () => `pay_${randomUUID().replaceAll('-', '').slice(0, 20)}`
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }

  const sourceModule = String(body.sourceModule || '').trim();
  if (!ALLOWED_ENGINE_MODULES.has(sourceModule)) {
    throw Object.assign(new Error(`Unsupported payment module: ${sourceModule || 'empty'}`), {
      statusCode: 422,
      code: 'UNSUPPORTED_PAYMENT_MODULE'
    });
  }

  const productId = String(body.productId || body.productCode || '').trim();
  const quantity = Number(body.quantity ?? 1);
  if (!productId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw Object.assign(new Error('Invalid productId or quantity.'), { statusCode: 422, code: 'INVALID_ORDER_INPUT' });
  }

  const sourceRecordId = body.sourceRecordId ? String(body.sourceRecordId).trim().slice(0, 128) : null;
  const nowDate = clock();
  const now = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + 60 * 60 * 1000).toISOString();
  const orderId = idGenerator();

  const prodRef = db.collection('payment_products').doc(productId);
  const orderRef = db.collection('payment_orders').doc(orderId);
  const fallbackEventRef = sourceModule === 'events' ? db.collection('community_events').doc(sourceRecordId || productId) : null;
  const fallbackCourseRef = sourceModule === 'academy' ? db.collection('academy_courses').doc(sourceRecordId || productId) : null;
  const fallbackMarketplaceRef = sourceModule === 'marketplace' ? db.collection('marketplace_products').doc(sourceRecordId || productId) : null;

  const marketplaceItems =
    sourceModule === 'marketplace' && Array.isArray(body.items) && body.items.length > 0
      ? body.items
          .map((item) => ({
            productId: String(item?.productId || '').trim(),
            quantity: Number(item?.quantity ?? 1)
          }))
          .filter((item) => item.productId && Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 1000)
      : null;

  const shippingMethod = sourceModule === 'marketplace'
    ? String(body.shippingMethod || 'pickup').trim() || 'pickup'
    : 'pickup';
  const rawAddr = body.shippingAddress && typeof body.shippingAddress === 'object' ? body.shippingAddress : {};
  const shippingAddress = sourceModule === 'marketplace'
    ? {
        recipientName: String(rawAddr.recipientName || actor.displayName || actor.username || '').trim().slice(0, 100),
        phone: String(rawAddr.phone || '').trim().slice(0, 32),
        email: String(rawAddr.email || actor.email || '').trim().slice(0, 120),
        address: String(rawAddr.address || '').trim().slice(0, 255),
        city: String(rawAddr.city || '').trim().slice(0, 100),
        postalCode: String(rawAddr.postalCode || '').trim().slice(0, 10)
      }
    : null;

  let verifiedShippingCostIdr = 0;
  let verifiedShippingItems = [];
  if (sourceModule === 'marketplace' && shippingMethod !== 'pickup') {
    const destPostal = validateIndonesianPostalCode(shippingAddress?.postalCode);
    if (!destPostal || !shippingAddress?.recipientName || !shippingAddress?.address) {
      throw Object.assign(new Error('Alamat penerima dan kode pos 5 digit wajib diisi untuk pengiriman kurir.'), {
        statusCode: 422,
        code: 'INVALID_SHIPPING_ADDRESS'
      });
    }
    if (!biteshipConfig?.configured) {
      throw Object.assign(new Error('Layanan pengiriman kurir Biteship belum aktif pada server.'), {
        statusCode: 503,
        code: biteshipConfig?.errorCode || 'BITESHIP_NOT_CONFIGURED'
      });
    }

    const itemsToQuote = marketplaceItems && marketplaceItems.length > 0
      ? marketplaceItems
      : [{ productId, quantity }];
    const productMap = new Map();
    let originPostal = biteshipConfig.originPostalCode;
    for (const item of itemsToQuote) {
      const mSnap = await db.collection('marketplace_products').doc(item.productId).get();
      if (mSnap.exists) {
        const d = mSnap.data();
        productMap.set(item.productId, d);
        if (d.originPostalCode && validateIndonesianPostalCode(d.originPostalCode)) {
          originPostal = String(d.originPostalCode).trim();
        }
      }
    }
    verifiedShippingItems = buildShippingItemsFromProducts({ items: itemsToQuote, productMap });
    const ratesRes = await biteshipRatesFn({
      apiKey: biteshipConfig.apiKey,
      originPostalCode: originPostal,
      destinationPostalCode: destPostal,
      items: verifiedShippingItems
    });
    const matchedRate = (ratesRes?.pricing || []).find((r) => r.id === shippingMethod);
    if (!matchedRate) {
      throw Object.assign(new Error(`Layanan pengiriman tidak tersedia atau tidak valid: ${shippingMethod}`), {
        statusCode: 422,
        code: 'INVALID_COURIER_METHOD'
      });
    }
    verifiedShippingCostIdr = Math.round(Number(matchedRate.price || 0));
  }

  return db.runTransaction(async (tx) => {
    if (marketplaceItems && marketplaceItems.length > 0) {
      let multiSubtotalIdr = 0;
      let multiQty = 0;
      const names = [];
      for (const item of marketplaceItems) {
        const mRef = db.collection('marketplace_products').doc(item.productId);
        const pRef = db.collection('payment_products').doc(item.productId);
        const [mSnap, pSnap] = await Promise.all([tx.get(mRef), tx.get(pRef)]);
        const itemData = pSnap.exists ? pSnap.data() : mSnap.exists ? mSnap.data() : null;
        if (!itemData || itemData.isActive === false || itemData.checkoutEnabled === false) {
          throw Object.assign(new Error(`Payment product not found or inactive: ${item.productId}`), {
            statusCode: 404,
            code: 'PAYMENT_PRODUCT_NOT_FOUND'
          });
        }
        if (itemData.stock !== undefined && itemData.stock !== null) {
          const avail = Number(itemData.stock);
          if (!Number.isSafeInteger(avail) || avail < item.quantity) {
            throw Object.assign(new Error(`Stok produk tidak mencukupi: ${itemData.name || item.productId}`), {
              statusCode: 409,
              code: 'INSUFFICIENT_STOCK'
            });
          }
        }
        const unitPrice = Number(itemData.priceIdr);
        if (!Number.isSafeInteger(unitPrice) || unitPrice < 1) {
          throw Object.assign(new Error('Invalid server product price.'), {
            statusCode: 422,
            code: 'INVALID_PRODUCT_PRICE'
          });
        }
        multiSubtotalIdr += unitPrice * item.quantity;
        multiQty += item.quantity;
        names.push(`${itemData.name || item.productId} (${item.quantity}x)`);
      }

      const multiTotalIdr = multiSubtotalIdr + verifiedShippingCostIdr;
      const order = {
        orderId,
        orderNumber: null,
        userId: actor.uid,
        sourceModule,
        sourceRecordId: sourceRecordId || marketplaceItems[0].productId,
        productId: marketplaceItems[0].productId,
        items: marketplaceItems,
        productName: names.join(', ').slice(0, 200),
        unitPriceIdr: marketplaceItems.length === 1 ? Math.round(multiSubtotalIdr / multiQty) : multiSubtotalIdr,
        quantity: multiQty,
        subtotalIdr: multiSubtotalIdr,
        shippingCostIdr: verifiedShippingCostIdr,
        shippingMethod,
        shippingAddress,
        shippingItems: verifiedShippingItems,
        shippingStatus: shippingMethod === 'pickup' ? 'pickup_ready' : 'pending_payment',
        waybillId: null,
        trackingUrl: null,
        discountIdr: 0,
        taxIdr: 0,
        totalIdr: multiTotalIdr,
        currency: 'IDR',
        paymentStatus: PAYMENT_STATES.CREATED,
        fulfillmentStatus: 'pending',
        expiresAt,
        paidAt: null,
        recordVersion: 1,
        createdAt: now,
        updatedAt: now
      };
      const audit = buildAuditEntry({
        actorId: actor.uid,
        action: 'payment_order.created',
        entityType: 'payment_orders',
        entityId: orderId,
        beforeData: null,
        afterData: { totalIdr: multiTotalIdr, subtotalIdr: multiSubtotalIdr, shippingCostIdr: verifiedShippingCostIdr, shippingMethod, sourceModule, productId: order.productId, quantity: multiQty, paymentStatus: PAYMENT_STATES.CREATED },
        now
      });
      tx.set(orderRef, order);
      tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
      return order;
    }

    const prodSnap = await tx.get(prodRef);
    let prod = prodSnap.exists ? prodSnap.data() : null;

    if (!prod && fallbackEventRef) {
      const evSnap = await tx.get(fallbackEventRef);
      if (evSnap.exists) {
        const ev = evSnap.data();
        const ticketPrice = Number(String(ev.ticketPrice || 0).replace(/[^0-9]/g, ''));
        if (ev.isPaid === true && Number.isSafeInteger(ticketPrice) && ticketPrice > 0) {
          prod = {
            productId,
            moduleCode: 'events',
            sourceRecordId: evSnap.id,
            name: ev.title || ev.name || 'Tiket Acara BaMbooChain',
            priceIdr: ticketPrice,
            currency: 'IDR',
            isActive: true
          };
        }
      }
    }

    if (!prod && fallbackCourseRef) {
      const courseSnap = await tx.get(fallbackCourseRef);
      if (courseSnap.exists) {
        const c = courseSnap.data();
        const coursePrice = Number(c.priceIdr ?? c.price ?? 0);
        if (c.isPaid === true && Number.isSafeInteger(coursePrice) && coursePrice > 0) {
          prod = {
            productId,
            moduleCode: 'academy',
            sourceRecordId: courseSnap.id,
            name: c.title || c.name || 'Kursus BaMbooChain Academy',
            priceIdr: coursePrice,
            currency: 'IDR',
            isActive: true
          };
        }
      }
    }

    if (!prod && fallbackMarketplaceRef) {
      const marketProdSnap = await tx.get(fallbackMarketplaceRef);
      if (marketProdSnap.exists) {
        const m = marketProdSnap.data();
        const marketPrice = Number(m.priceIdr);
        if (Number.isSafeInteger(marketPrice) && marketPrice > 0) {
          prod = {
            productId,
            moduleCode: 'marketplace',
            sourceRecordId: marketProdSnap.id,
            name: m.name || 'Produk Marketplace BaMbooChain',
            priceIdr: marketPrice,
            currency: 'IDR',
            isActive: m.isActive !== false
          };
        }
      }
    }

    if (!prod && MODULE_DEFAULT_PRODUCTS[productId] && MODULE_DEFAULT_PRODUCTS[productId].moduleCode === sourceModule) {
      const def = MODULE_DEFAULT_PRODUCTS[productId];
      prod = {
        productId,
        moduleCode: def.moduleCode,
        sourceRecordId: sourceRecordId || productId,
        name: def.name,
        priceIdr: def.priceIdr,
        currency: 'IDR',
        isActive: true
      };
    }

    if (!prod || prod.isActive === false || prod.checkoutEnabled === false) {
      if (sourceModule === 'boomboom') {
        throw Object.assign(new Error('BoomBoom server-side tariff configuration is not yet published.'), {
          statusCode: 422,
          code: 'NEEDS_PRICING_CONFIG'
        });
      }
      throw Object.assign(new Error(`Payment product not found or inactive: ${productId}`), {
        statusCode: 404,
        code: 'PAYMENT_PRODUCT_NOT_FOUND'
      });
    }
    if (prod.minOrder && quantity < Number(prod.minOrder)) {
      throw Object.assign(new Error(`Minimum order quantity is ${prod.minOrder}.`), {
        statusCode: 422,
        code: 'MIN_ORDER_NOT_MET'
      });
    }
    if (prod.moduleCode && prod.moduleCode !== sourceModule) {
      throw Object.assign(new Error('Product does not belong to requested module.'), {
        statusCode: 422,
        code: 'MODULE_PRODUCT_MISMATCH'
      });
    }
    const unitPriceIdr = Number(prod.priceIdr);
    if (!Number.isSafeInteger(unitPriceIdr) || unitPriceIdr < 1) {
      throw Object.assign(new Error('Invalid server product price.'), {
        statusCode: 422,
        code: 'INVALID_PRODUCT_PRICE'
      });
    }
    if (prod.currency && String(prod.currency).toUpperCase() !== 'IDR') {
      throw Object.assign(new Error('Only IDR currency is supported.'), {
        statusCode: 422,
        code: 'UNSUPPORTED_CURRENCY'
      });
    }

    const subtotalIdr = unitPriceIdr * quantity;
    const discountIdr = 0;
    const taxIdr = 0;
    const totalIdr = subtotalIdr + verifiedShippingCostIdr - discountIdr + taxIdr;

    const order = {
      orderId,
      orderNumber: null,
      userId: actor.uid,
      sourceModule,
      sourceRecordId: sourceRecordId || prod.sourceRecordId || null,
      productId,
      productName: String(prod.name || productId),
      unitPriceIdr,
      quantity,
      subtotalIdr,
      shippingCostIdr: verifiedShippingCostIdr,
      shippingMethod,
      ...(shippingAddress ? { shippingAddress } : {}),
      ...(verifiedShippingItems.length > 0 ? { shippingItems: verifiedShippingItems } : {}),
      ...(sourceModule === 'marketplace' ? { shippingStatus: shippingMethod === 'pickup' ? 'pickup_ready' : 'pending_payment', waybillId: null, trackingUrl: null } : {}),
      discountIdr,
      taxIdr,
      totalIdr,
      currency: 'IDR',
      paymentStatus: PAYMENT_STATES.CREATED,
      fulfillmentStatus: 'pending',
      expiresAt,
      paidAt: null,
      recordVersion: 1,
      createdAt: now,
      updatedAt: now
    };

    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'payment_order.created',
      entityType: 'payment_orders',
      entityId: orderId,
      afterData: { totalIdr, sourceModule, productId, quantity, paymentStatus: PAYMENT_STATES.CREATED },
      now
    });

    tx.set(orderRef, order);
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
    return order;
  });
}

export async function initiateEngineCheckout({
  db,
  actor,
  orderId,
  idempotencyKey,
  dokuClient,
  origin = 'https://www.bamboochain.id',
  returnPath = '/',
  clock = () => new Date()
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (!dokuClient?.configured || !isSupportedDokuEnv(dokuClient.environment)) {
    throw Object.assign(new Error('DOKU payment gateway is not configured on server.'), {
      statusCode: 503,
      code: dokuClient?.errorCode || 'DOKU_NOT_CONFIGURED'
    });
  }
  if (!Array.isArray(dokuClient.enabledChannels) || dokuClient.enabledChannels.length === 0) {
    throw Object.assign(new Error('Metode pembayaran DOKU belum tersedia: kanal pembayaran sedang dalam proses aktivasi.'), {
      statusCode: 503,
      code: 'DOKU_NO_CHANNELS_ENABLED'
    });
  }
  if (typeof orderId !== 'string' || !orderId.trim()) {
    throw Object.assign(new Error('orderId is required.'), { statusCode: 422, code: 'INVALID_REQUEST' });
  }
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8) {
    throw Object.assign(new Error('Valid Idempotency-Key header is required.'), {
      statusCode: 422,
      code: 'IDEMPOTENCY_KEY_REQUIRED'
    });
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const idemDocId = hash(`engine:${actor.uid}:${orderId}:${idempotencyKey.trim()}`);
  const idemRef = db.collection('payment_intent_idempotency').doc(idemDocId);
  const intentDocId = hash(orderId);
  const intentRef = db.collection('payment_intents').doc(intentDocId);

  const nowDate = clock();
  const now = nowDate.toISOString();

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
    if (order.expiresAt && new Date(order.expiresAt).getTime() <= nowDate.getTime()) {
      const expiredAudit = buildAuditEntry({
        actorId: actor.uid,
        action: 'payment_order.expired_before_checkout',
        entityType: 'payment_orders',
        entityId: orderId,
        beforeData: { paymentStatus: order.paymentStatus },
        afterData: { paymentStatus: PAYMENT_STATES.EXPIRED },
        now
      });
      tx.set(orderRef, {
        ...order,
        paymentStatus: PAYMENT_STATES.EXPIRED,
        recordVersion: (order.recordVersion || 1) + 1,
        updatedAt: now
      });
      tx.set(db.collection('payment_audit_logs').doc(expiredAudit.auditId), expiredAudit);
      return { expired: true };
    }

    const requestHash = hash(stableJson({ orderId, totalIdr: order.totalIdr, provider: 'doku' }));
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
        throw Object.assign(new Error('Checkout is already in progress for this order. Please retry status check.'), {
          statusCode: 409,
          code: 'CHECKOUT_IN_PROGRESS'
        });
      }
    }

    const intentId = `doku_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const invoiceNumber = `INV-${intentId}`;
    const newIntent = {
      intentId,
      orderId,
      targetCollection: 'payment_orders',
      sourceModule: order.sourceModule,
      buyerUid: order.userId,
      amountMinor: order.totalIdr,
      currency: 'IDR',
      provider: 'doku',
      providerOrderId: invoiceNumber,
      state: 'creating',
      requestHash,
      createdAt: now,
      updatedAt: now
    };

    tx.set(intentRef, newIntent);
    tx.set(idemRef, { intentId, requestHash, createdAt: now });
    tx.set(db.collection('payment_intent_ids').doc(hash(invoiceNumber)), {
      intentId,
      orderId,
      targetCollection: 'payment_orders',
      invoiceNumber
    });

    return { reuse: false, order, intent: newIntent };
  });

  if (prep.expired) {
    throw Object.assign(new Error('Order has expired.'), { statusCode: 409, code: 'ORDER_EXPIRED' });
  }
  if (prep.reuse) {
    return {
      paymentIntentId: prep.intent.intentId,
      orderId,
      orderNumber: prep.intent.providerOrderId,
      paymentStatus: prep.order.paymentStatus,
      expiresAt: prep.order.expiresAt,
      provider: 'doku',
      redirectUrl: prep.intent.redirectUrl
    };
  }

  const { order, intent } = prep;
  const safeOrigin = /^https:\/\//i.test(String(origin || '')) ? String(origin).replace(/\/+$/, '') : 'https://www.bamboochain.id';
  const cleanPath = typeof returnPath === 'string' && returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath : '/';
  const sep = cleanPath.includes('?') ? '&' : '?';
  const callbackUrl = `${safeOrigin}${cleanPath}${sep}paymentOrderId=${encodeURIComponent(orderId)}&dokuStatus=return`;

  let providerRes;
  try {
    providerRes = await dokuClient.createCheckoutPayment({
      invoiceNumber: intent.providerOrderId,
      amountIdr: order.totalIdr,
      customer: {
        uid: actor.uid,
        name: actor.displayName || actor.name || 'Pelanggan BaMbooChain',
        email: actor.email || 'customer@bamboochain.id'
      },
      items: [{
        productId: order.productId,
        name: order.productName,
        quantity: order.quantity,
        unitPriceIdr: order.unitPriceIdr
      }],
      shippingCostIdr: 0,
      callbackUrl,
      paymentDueMinutes: 60
    });
  } catch (err) {
    await intentRef.set({
      ...intent,
      state: 'failed',
      errorCode: err.code || 'DOKU_CHECKOUT_FAILED',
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
      providerToken: providerRes.providerToken,
      redirectUrl: providerRes.redirectUrl,
      updatedAt
    });
    tx.set(orderRef, {
      ...curOrder,
      orderNumber: intent.providerOrderId,
      paymentStatus: PAYMENT_STATES.PENDING,
      recordVersion: (curOrder.recordVersion || 1) + 1,
      updatedAt
    });
    tx.set(db.collection('provider_transactions').doc(intent.intentId), {
      providerTransactionRecordId: intent.intentId,
      intentId: intent.intentId,
      orderId,
      provider: 'doku',
      providerOrderId: intent.providerOrderId,
      providerState: 'pending',
      currency: 'IDR',
      amountMinor: order.totalIdr,
      createdAt: updatedAt,
      updatedAt
    });
    const audit = buildAuditEntry({
      actorId: actor.uid,
      action: 'payment_order.checkout_initiated',
      entityType: 'payment_orders',
      entityId: orderId,
      beforeData: { paymentStatus: curOrder.paymentStatus },
      afterData: { paymentStatus: PAYMENT_STATES.PENDING, orderNumber: intent.providerOrderId },
      now: updatedAt
    });
    tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
  });

  return {
    paymentIntentId: intent.intentId,
    orderId,
    orderNumber: intent.providerOrderId,
    paymentStatus: PAYMENT_STATES.PENDING,
    expiresAt: order.expiresAt,
    provider: 'doku',
    redirectUrl: providerRes.redirectUrl
  };
}

export async function getEngineOrderStatus({
  db,
  actor,
  orderId,
  dokuClient = null,
  paypalClient = null,
  duitkuClient = null,
  clock = () => new Date()
}) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  if (typeof orderId !== 'string' || !orderId.trim()) {
    throw Object.assign(new Error('orderId is required.'), { statusCode: 422, code: 'INVALID_REQUEST' });
  }

  const orderRef = db.collection('payment_orders').doc(orderId);
  const orderSnap = await orderRef.get();
  let order = orderSnap.exists ? orderSnap.data() : null;
  if (!order) {
    throw Object.assign(new Error('Payment order not found.'), { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }
  if (order.userId !== actor.uid && actor.isAdmin !== true) {
    throw Object.assign(new Error('Forbidden access to payment order.'), { statusCode: 403, code: 'FORBIDDEN_ORDER_ACCESS' });
  }

  let inquiryStatus = null;
  if (
    order.provider === 'paypal' &&
    order.paymentStatus === PAYMENT_STATES.PENDING &&
    order.paypalOrderId &&
    paypalClient?.configured
  ) {
    try {
      const ppOrder = await paypalClient.getOrder(order.paypalOrderId);
      const capture = ppOrder?.purchase_units?.[0]?.payments?.captures?.[0];
      inquiryStatus = String(capture?.status || ppOrder?.status || '').toUpperCase() || null;
      if (capture?.status === 'COMPLETED' && capture?.amount?.currency_code === 'USD' && (!order.fxSnapshot?.usdAmountString || capture.amount.value === order.fxSnapshot.usdAmountString)) {
        const now = clock().toISOString();
        await db.runTransaction(async (tx) => {
          const curSnap = await tx.get(orderRef);
          const curOrder = curSnap.exists ? curSnap.data() : null;
          if (!curOrder || curOrder.paymentStatus === PAYMENT_STATES.PAID) return;
          const preloaded = await getFulfillmentRefsAndSnaps(tx, db, curOrder);
          let nextFulfillment = curOrder.fulfillmentStatus;
          if (curOrder.fulfillmentStatus !== 'fulfilled') {
            applyModuleFulfillmentInTx(tx, { order: curOrder, preloaded, now });
            nextFulfillment = 'fulfilled';
          }
          tx.set(orderRef, {
            ...curOrder,
            paypalCaptureId: capture.id || curOrder.paypalCaptureId || null,
            captureTimestamp: capture.create_time || now,
            paymentStatus: PAYMENT_STATES.PAID,
            fulfillmentStatus: nextFulfillment,
            paidAt: curOrder.paidAt || now,
            recordVersion: (curOrder.recordVersion || 1) + 1,
            updatedAt: now
          });
        });
        const refreshedSnap = await orderRef.get();
        if (refreshedSnap.exists) order = refreshedSnap.data();
      }
    } catch {
      // Preserve authoritative Firestore state if PayPal upstream inquiry is unavailable
    }
  } else if (
    order.provider === 'duitku' &&
    order.paymentStatus === PAYMENT_STATES.PENDING &&
    duitkuClient?.configured
  ) {
    try {
      order = await syncDuitkuOrderStatus({ db, order, duitkuClient, clock });
    } catch {
      // Preserve authoritative Firestore state if Duitku upstream inquiry is unavailable
    }
  } else if (
    order.provider !== 'paypal' &&
    order.provider !== 'duitku' &&
    order.paymentStatus === PAYMENT_STATES.PENDING &&
    order.orderNumber &&
    dokuClient?.configured &&
    isSupportedDokuEnv(dokuClient.environment)
  ) {
    try {
      const inquiry = await dokuClient.getOrderStatus({ invoiceNumber: order.orderNumber });
      inquiryStatus = inquiry?.transactionStatus || null;
      if (inquiry && inquiry.invoiceNumber === order.orderNumber && inquiry.amountIdr === order.totalIdr) {
        const targetState = mapDokuToEngineState(inquiry.transactionStatus);
        if (targetState !== PAYMENT_STATES.PENDING) {
          const now = clock().toISOString();
          const intentRef = db.collection('payment_intents').doc(hash(orderId));
          const indexSnap = await db.collection('payment_intent_ids').doc(hash(order.orderNumber)).get();
          const intentId = indexSnap.exists ? indexSnap.data()?.intentId : null;
          const providerTxRef = intentId ? db.collection('provider_transactions').doc(intentId) : null;

          await db.runTransaction(async (tx) => {
            const curOrderSnap = await tx.get(orderRef);
            const curOrder = curOrderSnap.exists ? curOrderSnap.data() : null;
            if (!curOrder || !isValidEngineTransition(curOrder.paymentStatus, targetState)) return;
            if (curOrder.paymentStatus === PAYMENT_STATES.PAID) return;

            const curIntentSnap = await tx.get(intentRef);
            const curIntent = curIntentSnap.exists ? curIntentSnap.data() : null;
            const curProviderTxSnap = providerTxRef ? await tx.get(providerTxRef) : null;
            const curProviderTx = curProviderTxSnap?.exists ? curProviderTxSnap.data() : null;
            const preloadedFulfillment = targetState === PAYMENT_STATES.PAID
              ? await getFulfillmentRefsAndSnaps(tx, db, curOrder)
              : null;

            let nextFulfillmentStatus = curOrder.fulfillmentStatus || 'pending';
            if (targetState === PAYMENT_STATES.PAID) {
              const fRes = applyModuleFulfillmentInTx(tx, { order: curOrder, preloaded: preloadedFulfillment, now });
              if (fRes.fulfilled) nextFulfillmentStatus = 'fulfilled';
            }

            if (curIntent) {
              tx.set(intentRef, {
                ...curIntent,
                state: targetState.toLowerCase(),
                providerTransactionId: inquiry.originalRequestId || curIntent.providerTransactionId || null,
                updatedAt: now
              });
            }
            tx.set(orderRef, {
              ...curOrder,
              paymentStatus: targetState,
              fulfillmentStatus: nextFulfillmentStatus,
              paidAt: targetState === PAYMENT_STATES.PAID ? (curOrder.paidAt || now) : (curOrder.paidAt || null),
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
            const audit = buildAuditEntry({
              actorId: actor.uid,
              action: 'payment_order.status_inquiry_synced',
              entityType: 'payment_orders',
              entityId: orderId,
              beforeData: { paymentStatus: curOrder.paymentStatus, fulfillmentStatus: curOrder.fulfillmentStatus },
              afterData: { paymentStatus: targetState, fulfillmentStatus: nextFulfillmentStatus },
              now
            });
            tx.set(db.collection('payment_audit_logs').doc(audit.auditId), audit);
          });

          const refreshedSnap = await orderRef.get();
          if (refreshedSnap.exists) order = refreshedSnap.data();
        }
      }
    } catch {
      // Preserve authoritative Firestore state if upstream inquiry is temporarily unavailable
    }
  }

  return {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    provider: order.provider || 'doku',
    paypalOrderId: order.paypalOrderId || null,
    paypalCaptureId: order.paypalCaptureId || null,
    fxSnapshot: order.fxSnapshot || null,
    captureTimestamp: order.captureTimestamp || null,
    refundStatus: order.refundStatus || null,
    sourceModule: order.sourceModule,
    sourceRecordId: order.sourceRecordId,
    amountIdr: order.totalIdr,
    currency: order.currency || 'IDR',
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    expiresAt: order.expiresAt || null,
    paidAt: order.paidAt || null,
    ...(inquiryStatus ? { inquiryStatus } : {})
  };
}

export async function listUserPaymentOrders({ db, actor, limit = 30 }) {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }
  const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 50);

  const [engineSnap, marketSnap] = await Promise.all([
    db.collection('payment_orders').where('userId', '==', actor.uid).limit(safeLimit).get(),
    db.collection('marketplace_orders').where('buyerUid', '==', actor.uid).limit(safeLimit).get()
  ]);

  const engineOrders = engineSnap.docs.map((d) => {
    const x = d.data();
    return {
      orderId: x.orderId || d.id,
      orderNumber: x.orderNumber || null,
      provider: x.provider || 'doku',
      duitkuReference: x.duitkuReference || null,
      duitkuPaymentCode: x.duitkuPaymentCode || null,
      paypalOrderId: x.paypalOrderId || null,
      paypalCaptureId: x.paypalCaptureId || null,
      fxSnapshot: x.fxSnapshot || null,
      captureTimestamp: x.captureTimestamp || null,
      refundStatus: x.refundStatus || null,
      sourceModule: x.sourceModule || 'payment_engine',
      sourceRecordId: x.sourceRecordId || null,
      productName: x.productName || x.productId || 'Layanan BaMbooChain',
      amountIdr: x.totalIdr,
      subtotalIdr: x.subtotalIdr ?? x.totalIdr,
      shippingCostIdr: x.shippingCostIdr ?? 0,
      shippingMethod: x.shippingMethod || 'pickup',
      shippingStatus: x.shippingStatus || null,
      waybillId: x.waybillId || null,
      trackingUrl: x.trackingUrl || null,
      currency: x.currency || 'IDR',
      paymentStatus: x.paymentStatus || 'CREATED',
      fulfillmentStatus: x.fulfillmentStatus || 'pending',
      paidAt: x.paidAt || null,
      createdAt: x.createdAt || null
    };
  });

  const marketOrders = marketSnap.docs.map((d) => {
    const x = d.data();
    return {
      orderId: x.orderId || d.id,
      orderNumber: x.invoiceNumber || null,
      provider: x.provider || (x.midtransOrderId ? 'midtrans' : 'doku'),
      sourceModule: 'marketplace',
      sourceRecordId: x.items?.[0]?.productId || null,
      productName: x.items?.map((i) => i.name).join(', ') || 'Pesanan Marketplace',
      amountIdr: x.totalIdr,
      subtotalIdr: x.subtotalIdr ?? x.totalIdr,
      shippingCostIdr: x.shippingCostIdr ?? 0,
      shippingMethod: x.shippingMethod || 'pickup',
      shippingStatus: x.shippingStatus || null,
      waybillId: x.waybillId || null,
      trackingUrl: x.trackingUrl || null,
      currency: x.currency || 'IDR',
      paymentStatus: String(x.paymentState || x.status || 'pending').toUpperCase(),
      fulfillmentStatus: x.paymentState === 'paid' ? 'fulfilled' : 'pending',
      paidAt: x.paidAt || null,
      createdAt: x.createdAt || null
    };
  });

  return [...engineOrders, ...marketOrders].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}
