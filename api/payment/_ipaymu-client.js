import { createHash, createHmac } from 'node:crypto';

const IPAYMU_ENDPOINTS = Object.freeze({
  sandbox: 'https://sandbox.ipaymu.com',
  production: 'https://my.ipaymu.com'
});

/**
 * Formats a Date into YYYYMMDDHHmmss required by iPaymu v2 headers.
 */
export function formatIpaymuTimestamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    String(d.getUTCFullYear()) +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds())
  );
}

/**
 * Resolves iPaymu configuration from environment variables.
 * Enabled automatically when IPAYMU_VA and IPAYMU_API_KEY are set (unless IPAYMU_ENABLED=false).
 */
export function resolveIpaymuConfig(env = process.env) {
  const rawEnabled = String(env.IPAYMU_ENABLED ?? 'true').trim().toLowerCase();
  const enabled = rawEnabled !== 'false';
  const rawEnv = String(env.IPAYMU_ENV || 'production').trim().toLowerCase();
  const environment = rawEnv === 'sandbox' ? 'sandbox' : 'production';
  const va = String(env.IPAYMU_VA || '').trim();
  const apiKey = String(env.IPAYMU_API_KEY || '').trim();

  const baseUrlOverride = String(env.IPAYMU_BASE_URL || '').trim().replace(/\/+$/, '');
  const proxySecret = String(env.IPAYMU_PROXY_SECRET || '').trim();

  if (!enabled) {
    return {
      configured: false,
      enabled: false,
      environment,
      baseUrl: baseUrlOverride || IPAYMU_ENDPOINTS[environment],
      va: null,
      errorCode: 'IPAYMU_DISABLED'
    };
  }

  if (!va || !apiKey) {
    return {
      configured: false,
      enabled: true,
      environment,
      baseUrl: baseUrlOverride || IPAYMU_ENDPOINTS[environment],
      va: null,
      errorCode: 'IPAYMU_NOT_CONFIGURED'
    };
  }

  return {
    configured: true,
    enabled: true,
    environment,
    baseUrl: baseUrlOverride || IPAYMU_ENDPOINTS[environment],
    proxySecret,
    va,
    apiKey,
    errorCode: null
  };
}

/**
 * Computes iPaymu API v2 HMAC-SHA256 signature.
 */
export function computeIpaymuSignature({ method = 'POST', va, jsonBody, apiKey }) {
  const bodyHash = createHash('sha256').update(String(jsonBody || ''), 'utf8').digest('hex').toLowerCase();
  const stringToSign = `${String(method).toUpperCase()}:${va}:${bodyHash}:${apiKey}`;
  return createHmac('sha256', apiKey).update(stringToSign, 'utf8').digest('hex');
}

export function createIpaymuClient({ env = process.env, fetchImpl = fetch, clock = () => new Date() } = {}) {
  const cfg = resolveIpaymuConfig(env);

  if (!cfg.configured) {
    return {
      configured: false,
      environment: cfg.environment,
      va: null,
      errorCode: cfg.errorCode,
      createPayment: async () => {
        throw Object.assign(new Error('iPaymu checkout is not configured on server.'), {
          statusCode: 503,
          code: cfg.errorCode || 'IPAYMU_NOT_CONFIGURED'
        });
      },
      checkTransaction: async () => {
        throw Object.assign(new Error('iPaymu transaction inquiry is not configured on server.'), {
          statusCode: 503,
          code: cfg.errorCode || 'IPAYMU_NOT_CONFIGURED'
        });
      }
    };
  }

  const signedPost = async (path, payload) => {
    const jsonBody = JSON.stringify(payload);
    const signature = computeIpaymuSignature({
      method: 'POST',
      va: cfg.va,
      jsonBody,
      apiKey: cfg.apiKey
    });
    const timestamp = formatIpaymuTimestamp(clock());

    const res = await fetchImpl(`${cfg.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        va: cfg.va,
        signature,
        timestamp,
        ...(cfg.proxySecret ? { 'x-proxy-secret': cfg.proxySecret } : {})
      },
      body: jsonBody
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.Success === false || (data.Status && Number(data.Status) >= 400)) {
      throw Object.assign(new Error(data.Message || `iPaymu API error (${res.status})`), {
        statusCode: res.status >= 400 ? res.status : 502,
        code: 'IPAYMU_API_ERROR',
        providerResponse: data
      });
    }
    return data;
  };

  return {
    configured: true,
    environment: cfg.environment,
    va: cfg.va,
    errorCode: null,

    async createPayment({
      referenceId,
      productName,
      amountIdr,
      quantity = 1,
      returnUrl,
      notifyUrl,
      cancelUrl,
      buyerName,
      buyerEmail,
      buyerPhone
    }) {
      const safeAmount = Math.max(1000, Math.round(Number(amountIdr) || 0));
      const payload = {
        product: [String(productName || 'Produk BambooChain').slice(0, 100)],
        qty: ['1'],
        price: [String(safeAmount)],
        description: [`Order ${referenceId} (${quantity}x)`],
        returnUrl,
        notifyUrl,
        cancelUrl: cancelUrl || returnUrl,
        referenceId: String(referenceId),
        buyerName: String(buyerName || 'Pelanggan BambooChain').slice(0, 80),
        buyerEmail: String(buyerEmail || 'sabuminusantarajaya@gmail.com').slice(0, 100),
        buyerPhone: String(buyerPhone || '08174139994').replace(/[^0-9+]/g, '').slice(0, 20) || '08174139994'
      };

      const resp = await signedPost('/api/v2/payment', payload);
      const data = resp.Data || resp.data || {};
      const redirectUrl = data.Url || data.url || null;
      const sessionId = data.SessionID || data.sessionId || null;

      if (!redirectUrl) {
        throw Object.assign(new Error('iPaymu did not return a payment URL.'), {
          statusCode: 502,
          code: 'IPAYMU_MISSING_URL',
          providerResponse: resp
        });
      }

      return {
        sessionId: sessionId ? String(sessionId) : null,
        redirectUrl: String(redirectUrl),
        raw: resp
      };
    },

    async checkTransaction({ transactionId }) {
      const trxId = Number(transactionId);
      if (!Number.isFinite(trxId) || trxId <= 0) {
        throw Object.assign(new Error('Valid iPaymu transactionId is required.'), {
          statusCode: 400,
          code: 'INVALID_TRANSACTION_ID'
        });
      }
      const resp = await signedPost('/api/v2/transaction', {
        transactionId: trxId,
        account: cfg.va
      });
      return resp.Data || resp.data || resp;
    }
  };
}
