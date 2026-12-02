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
import { createDokuClient } from './_doku-client.js';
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

  if (['doku-order-create', 'doku-charge', 'doku-status', 'engine-order-create', 'engine-checkout', 'engine-status', 'engine-orders'].includes(rawAction)) {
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
      if (['doku-order-create', 'doku-charge', 'engine-order-create', 'engine-checkout'].includes(rawAction)) {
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
      if (rawAction === 'engine-status') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
        const dokuClient = createDokuClient();
        const result = await getEngineOrderStatus({ db, actor, orderId: req.query?.orderId, dokuClient });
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

  return res.status(404).json({ error: `Unknown payment action: ${rawAction}` });
}
