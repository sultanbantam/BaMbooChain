import { createHash, timingSafeEqual } from 'node:crypto';

/** Signature authenticity check only; it does not verify order ownership, amount, state transitions, or replay. */
function verifyMidtransNotificationSignature(notification, serverKey) {
  if (!notification || typeof notification !== 'object' || Array.isArray(notification) ||
      typeof serverKey !== 'string' || !serverKey ||
      typeof notification.order_id !== 'string' ||
      typeof notification.status_code !== 'string' ||
      typeof notification.gross_amount !== 'string' ||
      typeof notification.signature_key !== 'string' || !/^[a-f\d]{128}$/iu.test(notification.signature_key)) {
    return false;
  }
  const expected = createHash('sha512')
    .update(notification.order_id + notification.status_code + notification.gross_amount + serverKey, 'utf8')
    .digest();
  const supplied = Buffer.from(notification.signature_key, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/** Notification endpoint factory. Must use only a sandbox status-inquiry client and durable dedupe repository. */
export function createMidtransSandboxNotificationHandler({ serverKey, statusInquiry, webhookRepository } = {}) {
  if (typeof serverKey !== 'string' || !serverKey || statusInquiry?.environment !== 'sandbox' ||
      typeof statusInquiry?.getTransactionStatus !== 'function' ||
      typeof webhookRepository?.processProviderStatus !== 'function') return unavailableHandler;

  return async function midtransSandboxNotificationHandler(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    const notification = req.body;
    if (!notification || typeof notification !== 'object' || Array.isArray(notification) ||
        typeof notification.order_id !== 'string' || !/^[A-Za-z0-9._-]{1,50}$/u.test(notification.order_id) ||
        !verifyMidtransNotificationSignature(notification, serverKey)) {
      return res.status(401).json({ error: 'INVALID_PROVIDER_NOTIFICATION' });
    }
    try {
      // Query Midtrans directly for the current status; the signed notification is not treated as a state transition by itself.
      const status = await statusInquiry.getTransactionStatus({ orderId: notification.order_id });
      if (!status || status.provider !== 'midtrans' || status.environment !== 'sandbox' || status.orderId !== notification.order_id) {
        return res.status(503).json({ error: 'PROVIDER_STATUS_UNAVAILABLE' });
      }
      const result = await webhookRepository.processProviderStatus({ notification, status });
      return res.status(200).json({ received: true, outcome: result.outcome });
    } catch {
      // 503 lets Midtrans retry; do not acknowledge an event not durably recorded.
      return res.status(503).json({ error: 'NOTIFICATION_PROCESSING_UNAVAILABLE' });
    }
  };
}

export default async function handler(_req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
}

function unavailableHandler(_req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(503).json({ error: 'PAYMENT_NOTIFICATION_UNAVAILABLE' });
}
