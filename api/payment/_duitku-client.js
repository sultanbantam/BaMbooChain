import { createHash, timingSafeEqual } from 'node:crypto';

const DUITKU_ENDPOINTS = Object.freeze({
  sandbox: 'https://api-sandbox.duitku.com',
  production: 'https://api-prod.duitku.com'
});

const DUITKU_WEBAPI_ENDPOINTS = Object.freeze({
  sandbox: 'https://sandbox.duitku.com',
  production: 'https://passport.duitku.com'
});

const safeTimingEqual = (a, b) => {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

export function resolveDuitkuConfig(env = process.env) {
  const enabled = String(env.DUITKU_ENABLED || '').trim().toLowerCase() === 'true';
  const rawEnv = String(env.DUITKU_ENV || 'sandbox').trim().toLowerCase();
  const environment = rawEnv === 'production' ? 'production' : 'sandbox';
  const liveEnabled = String(env.DUITKU_LIVE_ENABLED || '').trim().toLowerCase() === 'true';
  const merchantCode = String(env.DUITKU_MERCHANT_CODE || '').trim();
  const apiKey = String(env.DUITKU_API_KEY || '').trim();

  if (!enabled) {
    return {
      configured: false,
      enabled: false,
      environment,
      baseUrl: DUITKU_ENDPOINTS[environment],
      merchantCode: null,
      errorCode: 'DUITKU_DISABLED'
    };
  }

  if (environment === 'production' && !liveEnabled) {
    return {
      configured: false,
      enabled: true,
      environment,
      baseUrl: DUITKU_ENDPOINTS.production,
      merchantCode: null,
      errorCode: 'DUITKU_LIVE_DISABLED'
    };
  }

  if (!merchantCode || !apiKey) {
    return {
      configured: false,
      enabled: true,
      environment,
      baseUrl: DUITKU_ENDPOINTS[environment],
      merchantCode: null,
      errorCode: 'DUITKU_NOT_CONFIGURED'
    };
  }

  return {
    configured: true,
    enabled: true,
    environment,
    baseUrl: DUITKU_ENDPOINTS[environment],
    merchantCode,
    apiKey,
    errorCode: null
  };
}

export function computeDuitkuPopSignature({ merchantCode, timestampMs, apiKey }) {
  return createHash('sha256')
    .update(`${merchantCode}${timestampMs}${apiKey}`, 'utf8')
    .digest('hex');
}

export function computeDuitkuCallbackSignature({ merchantCode, amount, merchantOrderId, apiKey }) {
  return createHash('md5')
    .update(`${merchantCode}${amount}${merchantOrderId}${apiKey}`, 'utf8')
    .digest('hex');
}

export function computeDuitkuStatusSignature({ merchantCode, merchantOrderId, apiKey }) {
  return createHash('md5')
    .update(`${merchantCode}${merchantOrderId}${apiKey}`, 'utf8')
    .digest('hex');
}

export function createDuitkuClient({ env = process.env, fetchImpl = fetch, clock = () => Date.now() } = {}) {
  const cfg = resolveDuitkuConfig(env);

  if (!cfg.configured) {
    return {
      configured: false,
      environment: cfg.environment,
      merchantCode: null,
      errorCode: cfg.errorCode,
      verifyCallbackSignature: () => false,
      createInvoice: async () => {
        throw Object.assign(new Error('Duitku checkout is not enabled or configured on server.'), {
          statusCode: 503,
          code: cfg.errorCode || 'DUITKU_DISABLED'
        });
      },
      getTransactionStatus: async () => {
        throw Object.assign(new Error('Duitku status inquiry is not enabled or configured on server.'), {
          statusCode: 503,
          code: cfg.errorCode || 'DUITKU_DISABLED'
        });
      }
    };
  }

  const verifyCallbackSignature = ({ merchantCode, amount, merchantOrderId, signature }) => {
    const mc = String(merchantCode ?? '').trim();
    const amt = String(amount ?? '').trim();
    const moid = String(merchantOrderId ?? '').trim();
    const sig = String(signature ?? '').trim().toLowerCase();
    if (!mc || !amt || !moid || !sig) return false;
    const expected = computeDuitkuCallbackSignature({
      merchantCode: mc,
      amount: amt,
      merchantOrderId: moid,
      apiKey: cfg.apiKey
    }).toLowerCase();
    return safeTimingEqual(expected, sig);
  };

  const createInvoice = async ({
    paymentAmount,
    merchantOrderId,
    productDetails,
    email,
    phoneNumber = '',
    customerVaName = 'Pelanggan BaMbooChain',
    callbackUrl,
    returnUrl,
    expiryPeriod = 60,
    paymentMethod = ''
  }) => {
    const timestampMs = String(clock());
    const signature = computeDuitkuPopSignature({
      merchantCode: cfg.merchantCode,
      timestampMs,
      apiKey: cfg.apiKey
    });

    const payload = {
      paymentAmount: Number(paymentAmount),
      merchantOrderId: String(merchantOrderId),
      productDetails: String(productDetails || 'Pembayaran BaMbooChain').slice(0, 255),
      email: String(email || 'pelanggan@bamboochain.id').slice(0, 255),
      customerVaName: String(customerVaName || 'Pelanggan BaMbooChain').slice(0, 255),
      callbackUrl: String(callbackUrl),
      returnUrl: String(returnUrl),
      expiryPeriod: Number(expiryPeriod) || 60
    };
    if (phoneNumber) payload.phoneNumber = String(phoneNumber).slice(0, 32);
    if (paymentMethod) payload.paymentMethod = String(paymentMethod).trim();

    const res = await fetchImpl(`${cfg.baseUrl}/api/merchant/createInvoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-duitku-merchantcode': cfg.merchantCode,
        'x-duitku-timestamp': timestampMs,
        'x-duitku-signature': signature
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.paymentUrl) {
      throw Object.assign(
        new Error(data.Message || data.statusMessage || 'Duitku createInvoice failed.'),
        { statusCode: res.status >= 400 ? res.status : 502, code: 'DUITKU_CREATE_INVOICE_FAILED' }
      );
    }

    return {
      merchantCode: data.merchantCode || cfg.merchantCode,
      reference: data.reference || null,
      paymentUrl: data.paymentUrl,
      vaNumber: data.vaNumber || null,
      qrString: data.qrString || null,
      statusCode: data.statusCode || null,
      statusMessage: data.statusMessage || null
    };
  };

  const getTransactionStatus = async ({ merchantOrderId }) => {
    const moid = String(merchantOrderId || '').trim();
    if (!moid) {
      throw Object.assign(new Error('merchantOrderId is required.'), { statusCode: 422, code: 'INVALID_ORDER_ID' });
    }
    const signature = computeDuitkuStatusSignature({
      merchantCode: cfg.merchantCode,
      merchantOrderId: moid,
      apiKey: cfg.apiKey
    });

    const res = await fetchImpl(`${DUITKU_WEBAPI_ENDPOINTS[cfg.environment]}/webapi/api/merchant/transactionStatus`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        merchantCode: cfg.merchantCode,
        merchantOrderId: moid,
        signature
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(
        new Error(data.statusMessage || 'Duitku transactionStatus inquiry failed.'),
        { statusCode: res.status >= 400 ? res.status : 502, code: 'DUITKU_STATUS_FAILED' }
      );
    }

    return {
      merchantOrderId: data.merchantOrderId || moid,
      reference: data.reference || null,
      amount: data.amount ?? null,
      statusCode: data.statusCode !== undefined ? String(data.statusCode) : null,
      statusMessage: data.statusMessage || null
    };
  };

  return {
    configured: true,
    environment: cfg.environment,
    merchantCode: cfg.merchantCode,
    errorCode: null,
    verifyCallbackSignature,
    createInvoice,
    getTransactionStatus
  };
}
