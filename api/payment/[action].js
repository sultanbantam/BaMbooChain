import midtransChargeHandler from './_midtrans-charge.js';
import midtransNotificationHandler, {
  createMidtransSandboxNotificationHandler
} from './_midtrans-notification.js';
import {
  createMidtransSandboxChargeHandler,
  calculateTrustedOrderTotal
} from './_midtrans-orchestration.js';

export {
  createMidtransSandboxNotificationHandler,
  createMidtransSandboxChargeHandler,
  calculateTrustedOrderTotal
};

export default async function handler(req, res) {
  const rawAction = String(req.query?.action || '').replace(/^\/+|\/+$/g, '');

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

  return res.status(404).json({ error: `Unknown payment action: ${rawAction}` });
}
