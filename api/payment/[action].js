import admin from 'firebase-admin';
import { getFirebaseAdmin } from '../_utils/firebaseAdmin.js';
import { applyRestrictedCorsHeaders, createInMemoryRateLimiter } from '../_utils/aiProxy.js';
import midtransChargeHandler from './_midtrans-charge.js';
import midtransNotificationHandler, {
  createMidtransSandboxNotificationHandler
} from './_midtrans-notification.js';
import {
  createMidtransSandboxChargeHandler,
  calculateTrustedOrderTotal
} from './_midtrans-orchestration.js';
import { createDokuClient, getDokuChannelAvailability } from './_doku-client.js';
import { createDuitkuClient, resolveDuitkuConfig } from './_duitku-client.js';
import { initiateDuitkuEngineCheckout, processDuitkuNotification } from './_duitku-orchestration.js';
import { createIpaymuClient, resolveIpaymuConfig } from './_ipaymu-client.js';
import { initiateIpaymuEngineCheckout, processIpaymuWebhook } from './_ipaymu-orchestration.js';
import { createPayPalClient, resolvePayPalConfig } from './_paypal-client.js';
import { createBiteshipShipment, getBiteshipTracking, resolveBiteshipConfig } from '../shipping/_biteship.js';
import { createPayPalFxQuote, getLatestUsdIdrRate } from './_fx-service.js';
import {
  capturePayPalEngineOrder,
  initiatePayPalEngineCheckout,
  processPayPalWebhook,
  refundPayPalEngineOrder,
  saveFxQuoteForOrder
} from './_paypal-orchestration.js';
import {
  createDokuOrder,
  createDokuCharge,
  processDokuNotification,
  getDokuOrderStatus
} from './_doku-orchestration.js';
import {
  createEngineOrder,
  initiateEngineCheckout,
  getEngineOrderStatus,
  listUserPaymentOrders
} from './_payment-engine.js';
import {
  enforceDistributedPaymentRateLimit,
  extractTrustedClientIp
} from './_rate-limiter.js';

export const config = {
  api: {
    bodyParser: false
  }
};

export {
  createMidtransSandboxNotificationHandler,
  createMidtransSandboxChargeHandler,
  calculateTrustedOrderTotal
};

const MAX_PAYMENT_BODY_BYTES = 1024 * 1024;

export const readRequestBodyBuffer = async (req, { maxBytes = MAX_PAYMENT_BODY_BYTES } = {}) => {
  if (Buffer.isBuffer(req?._rawBodyBuffer)) return req._rawBodyBuffer;

  let buf;
  if (Buffer.isBuffer(req?.rawBody)) {
    buf = req.rawBody;
  } else if (typeof req?.rawBody === 'string') {
    buf = Buffer.from(req.rawBody, 'utf8');
  } else if (typeof req?.body === 'string') {
    buf = Buffer.from(req.body, 'utf8');
  } else if (req && (typeof req[Symbol.asyncIterator] === 'function' || typeof req.on === 'function')) {
    const chunks = [];
    let totalBytes = 0;
    try {
      for await (const chunk of req) {
        const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += piece.length;
        if (totalBytes > maxBytes) {
          throw Object.assign(new Error('Request payload too large.'), {
            statusCode: 413,
            code: 'PAYLOAD_TOO_LARGE'
          });
        }
        chunks.push(piece);
      }
    } catch (err) {
      if (err?.statusCode === 413) throw err;
      throw Object.assign(new Error('Failed to read request body stream.'), {
        statusCode: 400,
        code: 'INVALID_REQUEST_BODY'
      });
    }
    buf = Buffer.concat(chunks);
  } else if (req?.body && typeof req.body === 'object') {
    buf = Buffer.from(JSON.stringify(req.body), 'utf8');
  } else {
    buf = Buffer.alloc(0);
  }

  if (buf.length > maxBytes) {
    throw Object.assign(new Error('Request payload too large.'), {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE'
    });
  }
  if (req && typeof req === 'object') {
    req._rawBodyBuffer = buf;
  }
  return buf;
};

const parseJsonBodyFromBuffer = (rawBuffer, { requireNonEmpty = false } = {}) => {
  if (!rawBuffer || rawBuffer.length === 0) {
    if (requireNonEmpty) {
      throw Object.assign(new Error('Empty request body.'), {
        statusCode: 400,
        code: 'EMPTY_NOTIFICATION_BODY'
      });
    }
    return {};
  }
  try {
    return JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON request body.'), {
      statusCode: 400,
      code: 'INVALID_JSON_BODY'
    });
  }
};

const defaultPaymentRateLimiter = createInMemoryRateLimiter();

export const extractClientIp = (req) => {
  const fwd = req?.headers?.['x-forwarded-for'] || req?.headers?.['X-Forwarded-For'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return String(req?.socket?.remoteAddress || req?.ip || 'unknown').slice(0, 64);
};

export const enforcePaymentRateLimit = ({
  rateLimiter = defaultPaymentRateLimiter,
  action,
  uid,
  ip,
  nowMs = Date.now()
}) => {
  const uidCheck = rateLimiter.checkAndConsume({
    key: `pay_uid:${action}:${uid}`,
    perMinuteLimit: 12,
    perHourLimit: 100,
    nowMs
  });
  if (!uidCheck.allowed) return uidCheck;

  const ipCheck = rateLimiter.checkAndConsume({
    key: `pay_ip:${action}:${ip || 'unknown'}`,
    perMinuteLimit: 24,
    perHourLimit: 200,
    nowMs
  });
  return ipCheck;
};

const resolvePaymentActor = async (req, db) => {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.split(' ')[1];
  const decoded = await admin.auth().verifyIdToken(idToken);
  const userSnap = await db.collection('users').doc(decoded.uid).get();
  const userData = userSnap.exists ? userSnap.data() : {};
  return {
    uid: decoded.uid,
    email: decoded.email || userData.email || '',
    isAdmin: Boolean(decoded.admin === true || decoded.role === 'admin_yayasan' || userData.isAdmin === true || userData.role === 'admin_yayasan'),
    ...userData
  };
};

export default async function handler(req, res) {
  const rawAction = String(req.query?.action || '').replace(/^\/+|\/+$/g, '');

  const isPostLike = ['POST', 'PUT', 'PATCH'].includes(String(req.method || '').toUpperCase());
  let rawBodyBuffer = null;
  if (isPostLike) {
    try {
      rawBodyBuffer = await readRequestBodyBuffer(req);
      req.rawBody = rawBodyBuffer;
      if (rawAction === 'doku-notification') {
        const contentType = String(req.headers?.['content-type'] || req.headers?.['Content-Type'] || '').toLowerCase();
        if (contentType && !contentType.includes('application/json')) {
          return res.status(415).json({ error: 'UNSUPPORTED_MEDIA_TYPE' });
        }
        req.body = parseJsonBodyFromBuffer(rawBodyBuffer, { requireNonEmpty: true });
      } else if (rawAction === 'duitku-notification' || rawAction === 'ipaymu-webhook') {
        const contentType = String(req.headers?.['content-type'] || req.headers?.['Content-Type'] || '').toLowerCase();
        if (contentType.includes('application/x-www-form-urlencoded')) {
          req.body = Object.fromEntries(new URLSearchParams(rawBodyBuffer.toString('utf8')));
        } else if (req.body === undefined) {
          req.body = parseJsonBodyFromBuffer(rawBodyBuffer, { requireNonEmpty: true });
        }
      } else if (req.body === undefined) {
        req.body = parseJsonBodyFromBuffer(rawBodyBuffer, { requireNonEmpty: false });
      }
    } catch (err) {
      return res.status(err.statusCode || 400).json({
        success: false,
        error: err.code || 'INVALID_REQUEST_BODY'
      });
    }
  }

  if (rawAction === 'midtrans-charge') {
    return midtransChargeHandler(req, res);
  }
  if (rawAction === 'midtrans-notification') {
    return midtransNotificationHandler(req, res);
  }
  if (rawAction === 'midtrans-orchestration') {
    const orchestrationHandler = createMidtransSandboxChargeHandler();
    return orchestrationHandler(req, res);
  }
  if (rawAction === 'engine-channels') {
    const cors = applyRestrictedCorsHeaders(req, res);
    if (!cors.allowed) {
      return res.status(403).json({ success: false, error: 'Origin not allowed by CORS policy.', code: 'CORS_ORIGIN_DENIED' });
    }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    const availability = getDokuChannelAvailability(createDokuClient());
    const paypalCfg = resolvePayPalConfig();
    const duitkuCfg = resolveDuitkuConfig();
    const ipaymuCfg = resolveIpaymuConfig();
    const biteshipCfg = resolveBiteshipConfig();
    const isProdEnv = process.env.VERCEL_ENV === 'production';
    const hasMidtransKey = Boolean(String(process.env.MIDTRANS_SERVER_KEY || '').trim());
    const midtransIsProd = process.env.MIDTRANS_IS_PRODUCTION === 'true';
    const midtransAvailable = isProdEnv
      ? (hasMidtransKey && midtransIsProd)
      : (hasMidtransKey || !isProdEnv);
    return res.status(200).json({
      success: true,
      ...availability,
      shipping: {
        provider: 'biteship',
        available: biteshipCfg.configured,
        errorCode: biteshipCfg.errorCode || null
      },
      providers: {
        doku: {
          label: 'DOKU — Indonesia Payment',
          available: availability.checkoutAvailable,
          environment: availability.environment,
          activeChannels: availability.activeChannels,
          unavailableChannels: availability.unavailableChannels
        },
        duitku: {
          label: 'Duitku — Indonesia Payment',
          available: duitkuCfg.configured,
          environment: duitkuCfg.environment,
          errorCode: duitkuCfg.errorCode || null,
          message: duitkuCfg.configured
            ? `Duitku aktif (${duitkuCfg.environment === 'production' ? 'Production' : 'Sandbox'}, IDR)`
            : 'Duitku belum diaktifkan pada lingkungan ini.'
        },
        midtrans: {
          label: 'Midtrans — Indonesia Payment',
          available: midtransAvailable,
          environment: midtransIsProd ? 'production' : 'sandbox',
          errorCode: midtransAvailable ? null : 'MIDTRANS_NOT_CONFIGURED'
        },
        paypal: {
          label: 'PayPal — International Payment',
          available: paypalCfg.configured,
          environment: paypalCfg.environment,
          currency: paypalCfg.currency || 'USD',
          errorCode: paypalCfg.errorCode || null,
          message: paypalCfg.configured
            ? `PayPal aktif (${paypalCfg.environment === 'live' ? 'Live' : 'Sandbox'}, USD)`
            : 'PayPal belum diaktifkan pada lingkungan ini.'
        },
        ipaymu: {
          label: 'iPaymu — VA, QRIS, E-Wallet & Retail',
          available: ipaymuCfg.configured,
          environment: ipaymuCfg.environment,
          errorCode: ipaymuCfg.errorCode || null,
          message: ipaymuCfg.configured
            ? `iPaymu aktif (${ipaymuCfg.environment === 'production' ? 'Production' : 'Sandbox'}, IDR)`
            : 'iPaymu belum diaktifkan pada lingkungan ini.'
        }
      }
    });
  }

  if (['doku-order-create', 'doku-charge', 'doku-status', 'engine-order-create', 'engine-checkout', 'engine-midtrans-checkout', 'engine-duitku-checkout', 'engine-ipaymu-checkout', 'engine-fx-quote', 'engine-paypal-checkout', 'engine-paypal-capture', 'engine-paypal-refund', 'engine-shipment-create', 'engine-shipment-track', 'engine-status', 'engine-orders'].includes(rawAction)) {
    const cors = applyRestrictedCorsHeaders(req, res);
    if (!cors.allowed) {
      return res.status(403).json({ success: false, error: 'Origin not allowed by CORS policy.', code: 'CORS_ORIGIN_DENIED' });
    }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();

    const app = getFirebaseAdmin();
    if (!app || app.error) {
      return res.status(503).json({ success: false, error: 'Firebase Admin not configured on server.' });
    }
    const db = admin.firestore();

    let actor = null;
    try {
      actor = await resolvePaymentActor(req, db);
    } catch {
      return res.status(401).json({ success: false, error: 'Invalid or expired authentication token.', code: 'UNAUTHENTICATED' });
    }
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    try {
      if (['doku-order-create', 'doku-charge', 'engine-order-create', 'engine-checkout', 'engine-midtrans-checkout', 'engine-duitku-checkout', 'engine-ipaymu-checkout', 'engine-fx-quote', 'engine-paypal-checkout', 'engine-paypal-capture', 'engine-shipment-create'].includes(rawAction)) {
        const rateRes = await enforceDistributedPaymentRateLimit({
          db,
          action: rawAction,
          uid: actor.uid,
          ip: extractTrustedClientIp(req)
        });
        if (!rateRes.allowed) {
          res.setHeader('Retry-After', String(rateRes.retryAfterSec || 60));
          return res.status(429).json({
            success: false,
            error: 'Too many payment requests. Please retry shortly.',
            code: 'RATE_LIMIT_EXCEEDED',
            retryAfterSec: rateRes.retryAfterSec || 60
          });
        }
      }
      if (rawAction === 'doku-order-create') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const order = await createDokuOrder({ db, actor, body: req.body || {} });
        return res.status(200).json({ success: true, order });
      }
      if (rawAction === 'doku-charge') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const dokuClient = createDokuClient();
        const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
        const origin = req.headers?.origin || 'https://www.bamboochain.id';
        const result = await createDokuCharge({
          db,
          actor,
          orderId: req.body?.orderId,
          idempotencyKey,
          dokuClient,
          origin
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'doku-status') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const dokuClient = createDokuClient();
        const result = await getDokuOrderStatus({ db, actor, orderId: req.query?.orderId, dokuClient });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-order-create') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const order = await createEngineOrder({ db, actor, body: req.body || {} });
        return res.status(200).json({ success: true, order });
      }
      if (rawAction === 'engine-checkout') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const dokuClient = createDokuClient();
        const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
        const origin = req.headers?.origin || 'https://www.bamboochain.id';
        const result = await initiateEngineCheckout({
          db,
          actor,
          orderId: req.body?.orderId,
          idempotencyKey,
          dokuClient,
          origin,
          returnPath: req.body?.returnPath
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-duitku-checkout') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const duitkuClient = createDuitkuClient();
        const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
        const origin = req.headers?.origin || 'https://www.bamboochain.id';
        const result = await initiateDuitkuEngineCheckout({
          db,
          actor,
          orderId: req.body?.orderId,
          idempotencyKey,
          duitkuClient,
          origin,
          returnPath: req.body?.returnPath,
          paymentMethod: req.body?.paymentMethod || ''
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-ipaymu-checkout') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const ipaymuClient = createIpaymuClient();
        const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
        const origin = req.headers?.origin || 'https://www.bamboochain.id';
        const result = await initiateIpaymuEngineCheckout({
          db,
          actor,
          orderId: req.body?.orderId,
          idempotencyKey,
          ipaymuClient,
          origin,
          returnPath: req.body?.returnPath
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-midtrans-checkout') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const orderId = String(req.body?.orderId || '').trim();
        if (!orderId) return res.status(422).json({ success: false, error: 'orderId is required.', code: 'INVALID_ORDER_ID' });

        const isProdEnv = process.env.VERCEL_ENV === 'production';
        const serverKey = String(process.env.MIDTRANS_SERVER_KEY || '').trim();
        const midtransIsProd = process.env.MIDTRANS_IS_PRODUCTION === 'true';
        if (!serverKey && isProdEnv) {
          return res.status(503).json({ success: false, error: 'Midtrans Production belum dikonfigurasi pada server.', code: 'MIDTRANS_NOT_CONFIGURED' });
        }
        if (isProdEnv && !midtransIsProd) {
          return res.status(503).json({ success: false, error: 'Midtrans Production mode belum diaktifkan.', code: 'MIDTRANS_SANDBOX_BLOCKED_IN_PROD' });
        }

        const orderRef = db.collection('payment_orders').doc(orderId);
        const orderSnap = await orderRef.get();
        const order = orderSnap.exists ? orderSnap.data() : null;
        if (!order) return res.status(404).json({ success: false, error: 'Payment order not found.', code: 'ORDER_NOT_FOUND' });
        if (order.userId !== actor.uid && actor.isAdmin !== true) {
          return res.status(403).json({ success: false, error: 'Forbidden access to payment order.', code: 'FORBIDDEN_ORDER_ACCESS' });
        }
        if (order.paymentStatus === 'PAID') {
          return res.status(409).json({ success: false, error: 'Order already paid.', code: 'ORDER_NOT_PAYABLE' });
        }

        let token = 'mock_midtrans_token_123';
        let redirectUrl = 'https://simulator.sandbox.midtrans.com/payment';
        if (serverKey) {
          const authString = Buffer.from(`${serverKey}:`).toString('base64');
          const baseUrl = midtransIsProd ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
          const snapRes = await fetch(`${baseUrl}/snap/v1/transactions`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Basic ${authString}`
            },
            body: JSON.stringify({
              transaction_details: {
                order_id: order.orderId,
                gross_amount: Math.round(Number(order.totalIdr))
              },
              customer_details: {
                first_name: actor.displayName || actor.username || 'Pelanggan',
                last_name: 'BaMbooChain',
                email: actor.email || 'pelanggan@bamboochain.id'
              },
              credit_card: { secure: true }
            })
          });
          const snapData = await snapRes.json().catch(() => ({}));
          if (!snapRes.ok || !snapData.redirect_url) {
            return res.status(502).json({
              success: false,
              error: Array.isArray(snapData.error_messages) ? snapData.error_messages.join(', ') : 'Gagal membuat transaksi Midtrans SNAP.',
              code: 'MIDTRANS_CHECKOUT_FAILED'
            });
          }
          token = snapData.token || null;
          redirectUrl = snapData.redirect_url;
        }

        const now = new Date().toISOString();
        await orderRef.set({
          ...order,
          provider: 'midtrans',
          paymentStatus: 'PENDING',
          midtransToken: token,
          updatedAt: now
        }, { merge: true });

        return res.status(200).json({
          success: true,
          orderId,
          provider: 'midtrans',
          environment: midtransIsProd ? 'production' : 'sandbox',
          paymentStatus: 'PENDING',
          token,
          redirectUrl
        });
      }
      if (rawAction === 'engine-shipment-create') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const orderId = String(req.body?.orderId || '').trim();
        if (!orderId) return res.status(422).json({ success: false, error: 'orderId is required.', code: 'INVALID_ORDER_ID' });

        const biteshipCfg = resolveBiteshipConfig();
        if (!biteshipCfg.configured) {
          return res.status(503).json({ success: false, error: 'Biteship belum dikonfigurasi pada server.', code: biteshipCfg.errorCode });
        }

        const orderRef = db.collection('payment_orders').doc(orderId);
        const orderSnap = await orderRef.get();
        const order = orderSnap.exists ? orderSnap.data() : null;
        if (!order) return res.status(404).json({ success: false, error: 'Payment order not found.', code: 'ORDER_NOT_FOUND' });
        if (order.userId !== actor.uid && actor.isAdmin !== true) {
          return res.status(403).json({ success: false, error: 'Forbidden access to payment order.', code: 'FORBIDDEN_ORDER_ACCESS' });
        }
        if (order.paymentStatus !== 'PAID') {
          return res.status(409).json({ success: false, error: 'Pengiriman hanya dapat dibuat setelah pembayaran berstatus PAID.', code: 'ORDER_NOT_PAID' });
        }
        if (order.waybillId && order.biteshipOrderId) {
          return res.status(200).json({
            success: true,
            orderId,
            biteshipOrderId: order.biteshipOrderId,
            waybillId: order.waybillId,
            trackingUrl: order.trackingUrl || null,
            shippingStatus: order.shippingStatus || 'confirmed'
          });
        }

        const ship = await createBiteshipShipment({
          apiKey: biteshipCfg.apiKey,
          order,
          origin: { postalCode: biteshipCfg.originPostalCode }
        });
        const now = new Date().toISOString();
        await orderRef.set({
          ...order,
          biteshipOrderId: ship.biteshipOrderId,
          waybillId: ship.waybillId,
          trackingUrl: ship.trackingUrl,
          shippingStatus: ship.status,
          updatedAt: now
        }, { merge: true });

        return res.status(200).json({ success: true, orderId, ...ship });
      }
      if (rawAction === 'engine-shipment-track') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const orderId = String(req.query?.orderId || '').trim();
        if (!orderId) return res.status(422).json({ success: false, error: 'orderId is required.', code: 'INVALID_ORDER_ID' });

        const orderSnap = await db.collection('payment_orders').doc(orderId).get();
        const order = orderSnap.exists ? orderSnap.data() : null;
        if (!order) return res.status(404).json({ success: false, error: 'Payment order not found.', code: 'ORDER_NOT_FOUND' });
        if (order.userId !== actor.uid && actor.isAdmin !== true) {
          return res.status(403).json({ success: false, error: 'Forbidden access to payment order.', code: 'FORBIDDEN_ORDER_ACCESS' });
        }
        if (order.shippingMethod === 'pickup') {
          return res.status(200).json({ success: true, orderId, shippingMethod: 'pickup', status: order.shippingStatus || 'pickup_ready', history: [] });
        }
        const biteshipCfg = resolveBiteshipConfig();
        if (!biteshipCfg.configured) {
          return res.status(200).json({
            success: true,
            orderId,
            waybillId: order.waybillId || null,
            trackingUrl: order.trackingUrl || null,
            status: order.shippingStatus || 'pending_shipment',
            history: []
          });
        }
        const [courierCode] = String(order.shippingMethod || '').split('_');
        const tracking = await getBiteshipTracking({
          apiKey: biteshipCfg.apiKey,
          biteshipTrackingId: order.biteshipOrderId || null,
          waybillId: order.waybillId || null,
          courierCode
        });
        return res.status(200).json({ success: true, orderId, ...tracking });
      }
      if (rawAction === 'engine-fx-quote') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const orderId = String(req.body?.orderId || '').trim();
        if (orderId) {
          const orderSnap = await db.collection('payment_orders').doc(orderId).get();
          const order = orderSnap.exists ? orderSnap.data() : null;
          if (!order) return res.status(404).json({ success: false, error: 'Payment order not found.', code: 'ORDER_NOT_FOUND' });
          if (order.userId !== actor.uid && actor.isAdmin !== true) {
            return res.status(403).json({ success: false, error: 'Forbidden access to payment order.', code: 'FORBIDDEN_ORDER_ACCESS' });
          }
          const quote = await createPayPalFxQuote({ idrAmount: order.totalIdr, forceRefresh: true });
          const saved = await saveFxQuoteForOrder({ db, actor, orderId, quote });
          return res.status(200).json({ success: true, quote: saved });
        }
        // Preview FX rate for display without creating an order
        const rateInfo = await getLatestUsdIdrRate({ forceRefresh: false });
        return res.status(200).json({ success: true, rateInfo });
      }
      if (rawAction === 'engine-paypal-checkout') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const paypalClient = createPayPalClient();
        const idempotencyKey = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
        const origin = req.headers?.origin || 'https://www.bamboochain.id';
        const result = await initiatePayPalEngineCheckout({
          db,
          actor,
          orderId: req.body?.orderId,
          quoteId: req.body?.quoteId,
          idempotencyKey,
          paypalClient,
          origin,
          returnPath: req.body?.returnPath
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-paypal-capture') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const paypalClient = createPayPalClient();
        const result = await capturePayPalEngineOrder({
          db,
          actor,
          orderId: req.body?.orderId,
          paypalOrderId: req.body?.paypalOrderId || null,
          paypalClient
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-paypal-refund') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const paypalClient = createPayPalClient();
        const result = await refundPayPalEngineOrder({
          db,
          actor,
          orderId: req.body?.orderId,
          usdAmountString: req.body?.usdAmountString || null,
          reason: req.body?.reason || 'Customer refund requested',
          paypalClient
        });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-status') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const dokuClient = createDokuClient();
        const paypalClient = createPayPalClient();
        const duitkuClient = createDuitkuClient();
        const result = await getEngineOrderStatus({ db, actor, orderId: req.query?.orderId, dokuClient, paypalClient, duitkuClient });
        return res.status(200).json({ success: true, ...result });
      }
      if (rawAction === 'engine-orders') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const orders = await listUserPaymentOrders({ db, actor, limit: req.query?.limit });
        return res.status(200).json({ success: true, orders });
      }
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        success: false,
        error: err.message,
        code: err.code || 'PAYMENT_ERROR'
      });
    }
  }

  if (rawAction === 'doku-notification') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

    const app = getFirebaseAdmin();
    if (!app || app.error) {
      return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
    }
    const db = admin.firestore();
    const dokuClient = createDokuClient();

    try {
      const rawBody = rawBodyBuffer ?? (await readRequestBodyBuffer(req));
      const body = req.body && typeof req.body === 'object' ? req.body : parseJsonBodyFromBuffer(rawBody, { requireNonEmpty: true });
      const result = await processDokuNotification({
        db,
        headers: req.headers || {},
        rawBody,
        body,
        requestTarget: '/api/payment/doku-notification',
        dokuClient
      });
      return res.status(200).json({ received: true, ...result });
    } catch (err) {
      const status = err.statusCode || 503;
      return res.status(status).json({ error: err.code || 'NOTIFICATION_PROCESSING_UNAVAILABLE' });
    }
  }

  if (rawAction === 'paypal-webhook') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

    const app = getFirebaseAdmin();
    if (!app || app.error) {
      return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
    }
    const db = admin.firestore();
    const paypalClient = createPayPalClient();

    try {
      const rawBody = rawBodyBuffer ?? (await readRequestBodyBuffer(req));
      const body = req.body && typeof req.body === 'object' ? req.body : parseJsonBodyFromBuffer(rawBody, { requireNonEmpty: true });
      const result = await processPayPalWebhook({
        db,
        headers: req.headers || {},
        body,
        paypalClient
      });
      return res.status(200).json({ received: true, ...result });
    } catch (err) {
      const status = err.statusCode || 503;
      return res.status(status).json({ error: err.code || 'PAYPAL_WEBHOOK_UNAVAILABLE' });
    }
  }

  if (rawAction === 'duitku-notification') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

    const app = getFirebaseAdmin();
    if (!app || app.error) {
      return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
    }
    const db = admin.firestore();
    const duitkuClient = createDuitkuClient();

    try {
      const rawBody = rawBodyBuffer ?? (await readRequestBodyBuffer(req));
      let body = req.body;
      if (!body || typeof body !== 'object') {
        const contentType = String(req.headers?.['content-type'] || req.headers?.['Content-Type'] || '').toLowerCase();
        body = contentType.includes('application/x-www-form-urlencoded')
          ? Object.fromEntries(new URLSearchParams(rawBody.toString('utf8')))
          : parseJsonBodyFromBuffer(rawBody, { requireNonEmpty: true });
      }
      await processDuitkuNotification({
        db,
        body,
        duitkuClient
      });
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).end('OK');
    } catch (err) {
      const status = err.statusCode || 503;
      return res.status(status).json({ error: err.code || 'DUITKU_NOTIFICATION_UNAVAILABLE' });
    }
  }

  if (rawAction === 'ipaymu-webhook') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

    const app = getFirebaseAdmin();
    if (!app || app.error) {
      return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
    }
    const db = admin.firestore();
    const ipaymuClient = createIpaymuClient();

    try {
      const rawBody = rawBodyBuffer ?? (await readRequestBodyBuffer(req));
      let body = req.body;
      if (!body || typeof body !== 'object') {
        const contentType = String(req.headers?.['content-type'] || req.headers?.['Content-Type'] || '').toLowerCase();
        body = contentType.includes('application/x-www-form-urlencoded')
          ? Object.fromEntries(new URLSearchParams(rawBody.toString('utf8')))
          : parseJsonBodyFromBuffer(rawBody, { requireNonEmpty: true });
      }
      await processIpaymuWebhook({
        db,
        payload: body,
        ipaymuClient
      });
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).end('OK');
    } catch (err) {
      const status = err.statusCode || 503;
      return res.status(status).json({ error: err.code || 'IPAYMU_WEBHOOK_UNAVAILABLE' });
    }
  }

  return res.status(404).json({ error: `Unknown payment action: ${rawAction}` });
}
