import admin from 'firebase-admin';
import { getFirebaseAdmin } from '../_utils/firebaseAdmin.js';
import { applyRestrictedCorsHeaders } from '../_utils/aiProxy.js';
import {
  buildShippingItemsFromProducts,
  fetchBiteshipRates,
  resolveBiteshipConfig
} from './_biteship.js';

export default async function handler(req, res) {
  const cors = applyRestrictedCorsHeaders(req, res);
  if (!cors.allowed) {
    return res.status(403).json({ success: false, error: 'Origin not allowed by CORS policy.', code: 'CORS_ORIGIN_DENIED' });
  }
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const cfg = resolveBiteshipConfig();
  if (!cfg.configured) {
    return res.status(503).json({
      success: false,
      error: 'Layanan ongkos kirim Biteship belum dikonfigurasi pada server.',
      code: cfg.errorCode
    });
  }

  try {
    const { destination_postal_code, items } = req.body || {};
    const requestedItems = Array.isArray(items) ? items : [];
    const productMap = new Map();
    let originPostalCode = cfg.originPostalCode;

    const app = getFirebaseAdmin();
    if (app && !app.error && requestedItems.length > 0) {
      const db = admin.firestore();
      const ids = [...new Set(requestedItems.map((i) => String(i?.id || i?.productId || '').trim()).filter(Boolean))].slice(0, 20);
      if (ids.length > 0) {
        const snaps = await Promise.all(ids.map((id) => db.collection('marketplace_products').doc(id).get()));
        for (const s of snaps) {
          if (s.exists) {
            const d = s.data();
            productMap.set(s.id, d);
            if (d.originPostalCode && /^\d{5}$/.test(String(d.originPostalCode).trim())) {
              originPostalCode = String(d.originPostalCode).trim();
            }
          }
        }
      }
    }

    const normalizedItems = buildShippingItemsFromProducts({ items: requestedItems, productMap });
    const result = await fetchBiteshipRates({
      apiKey: cfg.apiKey,
      originPostalCode,
      destinationPostalCode: destination_postal_code,
      items: normalizedItems
    });

    return res.status(200).json(result);
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      error: error.message || 'Gagal menghitung ongkos kirim.',
      code: error.code || 'BITESHIP_RATES_ERROR'
    });
  }
}
