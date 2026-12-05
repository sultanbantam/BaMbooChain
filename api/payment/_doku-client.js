import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const DOKU_SANDBOX_BASE_URL = 'https://api-sandbox.doku.com';
const DOKU_PRODUCTION_BASE_URL = 'https://api.doku.com';

export const DEFAULT_DOKU_ENABLED_CHANNELS = Object.freeze([]);

export const DOKU_ALLOWED_NON_SNAP_CHANNELS = Object.freeze([
  'CREDIT_CARD',
  'VIRTUAL_ACCOUNT_BCA',
  'VIRTUAL_ACCOUNT_MANDIRI',
  'VIRTUAL_ACCOUNT_BRI',
  'VIRTUAL_ACCOUNT_BNI',
  'VIRTUAL_ACCOUNT_PERMATA',
  'VIRTUAL_ACCOUNT_CIMB',
  'VIRTUAL_ACCOUNT_BSI',
  'VIRTUAL_ACCOUNT_DANAMON',
  'EMONEY_OVO',
  'EMONEY_SHOPEEPAY',
  'EMONEY_DANA',
  'EMONEY_LINKAJA',
  'ONLINE_TO_OFFLINE_ALFA',
  'ONLINE_TO_OFFLINE_INDOMARET'
]);

const ALLOWED_NON_SNAP_SET = new Set(DOKU_ALLOWED_NON_SNAP_CHANNELS);

export function filterAllowedDokuChannels(channels, { allowQris = false } = {}) {
  if (!Array.isArray(channels)) return [];
  const seen = new Set();
  const result = [];
  for (const item of channels) {
    const code = String(item || '').trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    if (code === 'QRIS') {
      if (allowQris === true) {
        seen.add(code);
        result.push(code);
      }
      continue;
    }
    if (ALLOWED_NON_SNAP_SET.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }
  return result;
}

export const DOKU_CHANNEL_CATALOG = Object.freeze({
  VIRTUAL_ACCOUNT_BCA: { code: 'VIRTUAL_ACCOUNT_BCA', label: 'Virtual Account BCA', category: 'virtual_account' },
  VIRTUAL_ACCOUNT_MANDIRI: { code: 'VIRTUAL_ACCOUNT_MANDIRI', label: 'Virtual Account Mandiri', category: 'virtual_account' },
  VIRTUAL_ACCOUNT_BRI: { code: 'VIRTUAL_ACCOUNT_BRI', label: 'Virtual Account BRI', category: 'virtual_account' },
  VIRTUAL_ACCOUNT_BNI: { code: 'VIRTUAL_ACCOUNT_BNI', label: 'Virtual Account BNI', category: 'virtual_account' },
  VIRTUAL_ACCOUNT_PERMATA: { code: 'VIRTUAL_ACCOUNT_PERMATA', label: 'Virtual Account Permata', category: 'virtual_account' },
  CREDIT_CARD: { code: 'CREDIT_CARD', label: 'Kartu Kredit / Debit (3DS)', category: 'cards' },
  QRIS: { code: 'QRIS', label: 'QRIS', category: 'qris' }
});

export function resolveEnvScopedDokuChannelsRaw(dokuEnv = process.env.DOKU_ENV || 'sandbox', env = process.env) {
  const cleanEnv = String(dokuEnv || '').trim().toLowerCase();
  if (cleanEnv === 'production') {
    return env?.DOKU_PRODUCTION_ENABLED_CHANNELS ?? env?.DOKU_ENABLED_CHANNELS;
  }
  if (cleanEnv === 'sandbox') {
    return env?.DOKU_SANDBOX_ENABLED_CHANNELS ?? env?.DOKU_ENABLED_CHANNELS;
  }
  return undefined;
}

export function resolveDokuEnabledChannels(
  raw,
  {
    dokuEnv = process.env.DOKU_ENV || 'sandbox',
    allowQris = process.env.DOKU_QRIS_APPROVED === 'true',
    env = process.env
  } = {}
) {
  const effectiveRaw = raw !== undefined ? raw : resolveEnvScopedDokuChannelsRaw(dokuEnv, env);
  if (!effectiveRaw || typeof effectiveRaw !== 'string' || !effectiveRaw.trim()) {
    return [];
  }
  const parsed = effectiveRaw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return filterAllowedDokuChannels(parsed, { allowQris });
}

export function getDokuChannelAvailability(dokuClient) {
  const environment = dokuClient?.environment || 'unconfigured';
  const configured = Boolean(dokuClient?.configured);
  const enabledCodes = configured && Array.isArray(dokuClient?.enabledChannels) ? dokuClient.enabledChannels : [];
  const enabledSet = new Set(enabledCodes);

  const activeChannels = enabledCodes.map((code) => ({
    code,
    label: DOKU_CHANNEL_CATALOG[code]?.label || code,
    category: DOKU_CHANNEL_CATALOG[code]?.category || 'other',
    status: 'ACTIVE'
  }));

  const unavailableChannels = ['VIRTUAL_ACCOUNT_BCA', 'CREDIT_CARD', 'QRIS']
    .filter((code) => !enabledSet.has(code))
    .map((code) => ({
      code,
      label: DOKU_CHANNEL_CATALOG[code].label,
      category: DOKU_CHANNEL_CATALOG[code].category,
      status: 'ACTIVATING',
      message: `${DOKU_CHANNEL_CATALOG[code].label} sedang dalam proses aktivasi.`
    }));

  const checkoutAvailable = configured && activeChannels.length > 0;
  return {
    environment,
    checkoutAvailable,
    activeChannels,
    unavailableChannels,
    message: checkoutAvailable
      ? `Metode pembayaran aktif (${environment}): ${activeChannels.map((c) => c.label).join(', ')}.`
      : 'Pembayaran DOKU belum tersedia: kanal pembayaran sedang dalam proses aktivasi.'
  };
}

export function formatDokuTimestamp(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function computeDokuDigest(rawBody) {
  const payload = Buffer.isBuffer(rawBody)
    ? rawBody
    : typeof rawBody === 'string'
      ? Buffer.from(rawBody, 'utf8')
      : Buffer.from(JSON.stringify(rawBody ?? {}), 'utf8');
  return createHash('sha256').update(payload).digest('base64');
}

export function buildDokuSignature({
  clientId,
  requestId,
  requestTimestamp,
  requestTarget,
  rawBody = null,
  secretKey
}) {
  if (!clientId || !requestId || !requestTimestamp || !requestTarget || !secretKey) {
    throw Object.assign(new Error('Missing required DOKU signature components.'), {
      statusCode: 500,
      code: 'DOKU_SIGNATURE_COMPONENTS_MISSING'
    });
  }

  const lines = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${requestTimestamp}`,
    `Request-Target:${requestTarget}`
  ];

  if (rawBody !== null && rawBody !== undefined) {
    lines.push(`Digest:${computeDokuDigest(rawBody)}`);
  }

  const componentString = lines.join('\n');
  const signature = createHmac('sha256', secretKey).update(componentString, 'utf8').digest('base64');
  return `HMACSHA256=${signature}`;
}

export function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyDokuWebhookSignature({
  headers = {},
  rawBody,
  requestTarget,
  clientId,
  secretKey
}) {
  if (!clientId || !secretKey || !requestTarget) return false;

  const getHeader = (name) => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) return Array.isArray(v) ? v[0] : v;
    }
    return undefined;
  };

  const incomingClientId = getHeader('client-id');
  const requestId = getHeader('request-id');
  const requestTimestamp = getHeader('request-timestamp');
  const incomingSignature = getHeader('signature');

  if (!incomingClientId || !requestId || !requestTimestamp || !incomingSignature) {
    return false;
  }
  if (!safeEqualStrings(String(incomingClientId).trim(), String(clientId).trim())) {
    return false;
  }

  const expectedSignature = buildDokuSignature({
    clientId: String(incomingClientId).trim(),
    requestId: String(requestId).trim(),
    requestTimestamp: String(requestTimestamp).trim(),
    requestTarget,
    rawBody,
    secretKey
  });

  return safeEqualStrings(String(incomingSignature).trim(), expectedSignature);
}

export function isValidDokuCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'doku.com' || url.hostname.endsWith('.doku.com')) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function createDokuClient({
  clientId = process.env.DOKU_CLIENT_ID,
  secretKey = process.env.DOKU_SECRET_KEY,
  dokuEnv = process.env.DOKU_ENV || 'sandbox',
  allowQris = process.env.DOKU_QRIS_APPROVED === 'true',
  enabledChannels = resolveDokuEnabledChannels(undefined, { dokuEnv, allowQris }),
  allowedEnvs = ['sandbox', 'production'],
  fetchImpl = globalThis.fetch,
  timeoutMs = 20_000
} = {}) {
  const cleanClientId = String(clientId || '').trim();
  const cleanSecretKey = String(secretKey || '').trim();
  const cleanEnv = String(dokuEnv || '').trim().toLowerCase();

  if (!cleanClientId || !cleanSecretKey) {
    return {
      configured: false,
      environment: cleanEnv || 'unconfigured',
      errorCode: 'DOKU_NOT_CONFIGURED'
    };
  }
  if (!allowedEnvs.includes(cleanEnv) || (cleanEnv !== 'sandbox' && cleanEnv !== 'production')) {
    return {
      configured: false,
      environment: cleanEnv || 'unconfigured',
      errorCode: allowedEnvs.length === 1 && allowedEnvs[0] === 'sandbox' ? 'DOKU_SANDBOX_ONLY' : 'DOKU_INVALID_ENV'
    };
  }

  const baseUrl = cleanEnv === 'production' ? DOKU_PRODUCTION_BASE_URL : DOKU_SANDBOX_BASE_URL;
  const activeChannels = filterAllowedDokuChannels(enabledChannels, { allowQris });

  const signedFetch = async ({ method, targetPath, bodyObj = null }) => {
    const requestId = randomUUID();
    const requestTimestamp = formatDokuTimestamp(new Date());
    const rawBody = bodyObj !== null ? JSON.stringify(bodyObj) : null;
    const signature = buildDokuSignature({
      clientId: cleanClientId,
      requestId,
      requestTimestamp,
      requestTarget: targetPath,
      rawBody,
      secretKey: cleanSecretKey
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        'Client-Id': cleanClientId,
        'Request-Id': requestId,
        'Request-Timestamp': requestTimestamp,
        Signature: signature
      };
      if (rawBody !== null) {
        headers['Content-Type'] = 'application/json';
      }

      const res = await fetchImpl(`${baseUrl}${targetPath}`, {
        method,
        headers,
        ...(rawBody !== null ? { body: rawBody } : {}),
        signal: controller.signal
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data, requestId };
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error('DOKU API request timed out.'), { statusCode: 504, code: 'DOKU_TIMEOUT' });
      }
      throw Object.assign(new Error('DOKU API unavailable.'), { statusCode: 502, code: 'DOKU_UPSTREAM_ERROR' });
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    configured: true,
    environment: cleanEnv,
    baseUrl,
    enabledChannels: activeChannels,
    clientId: cleanClientId,
    secretKey: cleanSecretKey,

    async createCheckoutPayment({
      invoiceNumber,
      amountIdr,
      customer = {},
      items = [],
      shippingCostIdr = 0,
      shippingMethod = 'pickup',
      callbackUrl,
      callbackUrlCancel,
      paymentDueMinutes = 60
    }) {
      if (activeChannels.length === 0) {
        throw Object.assign(
          new Error('Metode pembayaran DOKU belum tersedia: kanal pembayaran sedang dalam proses aktivasi.'),
          {
            statusCode: 503,
            code: 'DOKU_NO_CHANNELS_ENABLED'
          }
        );
      }
      const lineItems = items.map((item) => ({
        id: String(item.productId || item.id).slice(0, 64),
        name: String(item.name || 'Produk YSNJ').slice(0, 128),
        quantity: Number(item.quantity),
        price: Number(item.unitPriceIdr)
      }));

      if (Number.isSafeInteger(shippingCostIdr) && shippingCostIdr > 0) {
        lineItems.push({
          id: `SHIP-${String(shippingMethod || 'STANDARD').toUpperCase()}`.slice(0, 64),
          name: `Ongkos Kirim (${String(shippingMethod || 'standard')})`.slice(0, 128),
          quantity: 1,
          price: shippingCostIdr
        });
      }

      const lineItemsTotal = lineItems.reduce((sum, li) => sum + li.price * li.quantity, 0);
      if (lineItemsTotal !== amountIdr) {
        throw Object.assign(new Error('Order amount does not match line items total.'), {
          statusCode: 409,
          code: 'DOKU_LINE_ITEMS_MISMATCH'
        });
      }

      const payload = {
        order: {
          amount: amountIdr,
          invoice_number: invoiceNumber,
          currency: 'IDR',
          callback_url: callbackUrl,
          ...(callbackUrlCancel ? { callback_url_cancel: callbackUrlCancel } : {}),
          line_items: lineItems
        },
        payment: {
          payment_due_date: paymentDueMinutes,
          payment_method_types: activeChannels
        },
        customer: {
          id: String(customer.uid || 'guest').slice(0, 64),
          name: String(customer.name || 'Pelanggan BaMbooChain').slice(0, 64),
          email: String(customer.email || 'customer@bamboochain.id').slice(0, 128)
        }
      };

      const res = await signedFetch({
        method: 'POST',
        targetPath: '/checkout/v1/payment',
        bodyObj: payload
      });

      const checkoutUrl = res.data?.response?.payment?.url;
      if (!res.ok || !checkoutUrl || !isValidDokuCheckoutUrl(checkoutUrl)) {
        const upstreamMsg =
          res.data?.error?.message ||
          res.data?.message ||
          (Array.isArray(res.data?.error_messages) ? res.data.error_messages.join(', ') : null) ||
          'DOKU checkout rejected request';
        console.error('[DOKU Checkout] Upstream error:', {
          status: res.status,
          requestId: res.requestId,
          invoiceNumber,
          message: String(upstreamMsg).slice(0, 200)
        });
        throw Object.assign(new Error('Failed to create DOKU Checkout payment.'), {
          statusCode: 502,
          code: 'DOKU_CHECKOUT_FAILED'
        });
      }

      return {
        provider: 'doku',
        environment: cleanEnv,
        invoiceNumber: res.data?.response?.order?.invoice_number || invoiceNumber,
        providerToken: res.data?.response?.payment?.token_id || res.data?.response?.uuid || res.requestId,
        redirectUrl: checkoutUrl,
        requestId: res.requestId
      };
    },

    async getOrderStatus({ invoiceNumber }) {
      const targetPath = `/orders/v1/status/${encodeURIComponent(invoiceNumber)}`;
      const res = await signedFetch({
        method: 'GET',
        targetPath,
        bodyObj: null
      });
      if (!res.ok || !res.data) {
        throw Object.assign(new Error('Failed to inquire DOKU order status.'), {
          statusCode: 502,
          code: 'DOKU_STATUS_INQUIRY_FAILED'
        });
      }
      return {
        provider: 'doku',
        environment: cleanEnv,
        invoiceNumber: res.data?.order?.invoice_number || invoiceNumber,
        amountIdr: Number(res.data?.order?.amount ?? 0),
        transactionStatus: String(res.data?.transaction?.status || '').toUpperCase(),
        originalRequestId: res.data?.transaction?.original_request_id || res.data?.transaction?.id || null,
        raw: res.data
      };
    }
  };
}

export function createDokuSandboxClient(options = {}) {
  return createDokuClient({ ...options, allowedEnvs: ['sandbox'] });
}
