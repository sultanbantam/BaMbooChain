const PAYPAL_SANDBOX_BASE_URL = 'https://api-m.sandbox.paypal.com';
const PAYPAL_LIVE_BASE_URL = 'https://api-m.paypal.com';

export function resolvePayPalConfig(env = process.env) {
  const rawEnv = String(env.PAYPAL_ENV || 'sandbox').trim().toLowerCase();
  const enabled = String(env.PAYPAL_ENABLED || '').trim().toLowerCase() === 'true';
  const liveExplicitlyApproved = String(env.PAYPAL_LIVE_ENABLED || '').trim().toLowerCase() === 'true';
  const currency = String(env.PAYPAL_CURRENCY || 'USD').trim().toUpperCase();
  const webhookId = String(env.PAYPAL_WEBHOOK_ID || '').trim();

  if (!enabled) {
    return { configured: false, enabled: false, environment: rawEnv || 'sandbox', errorCode: 'PAYPAL_DISABLED' };
  }
  if (rawEnv !== 'sandbox' && rawEnv !== 'live') {
    return { configured: false, enabled: true, environment: rawEnv || 'invalid', errorCode: 'PAYPAL_INVALID_ENV' };
  }
  if (rawEnv === 'live' && !liveExplicitlyApproved) {
    return { configured: false, enabled: true, environment: 'live', errorCode: 'PAYPAL_LIVE_DISABLED_BY_DEFAULT' };
  }
  if (currency !== 'USD') {
    return { configured: false, enabled: true, environment: rawEnv, errorCode: 'PAYPAL_UNSUPPORTED_CURRENCY' };
  }

  const clientId = rawEnv === 'live'
    ? String(env.PAYPAL_LIVE_CLIENT_ID || '').trim()
    : String(env.PAYPAL_SANDBOX_CLIENT_ID || '').trim();
  const clientSecret = rawEnv === 'live'
    ? String(env.PAYPAL_LIVE_CLIENT_SECRET || '').trim()
    : String(env.PAYPAL_SANDBOX_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    return { configured: false, enabled: true, environment: rawEnv, errorCode: 'PAYPAL_NOT_CONFIGURED' };
  }

  return {
    configured: true,
    enabled: true,
    environment: rawEnv,
    baseUrl: rawEnv === 'live' ? PAYPAL_LIVE_BASE_URL : PAYPAL_SANDBOX_BASE_URL,
    clientId,
    clientSecret,
    webhookId,
    currency
  };
}

export function createPayPalClient({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 20_000,
  ...overrides
} = {}) {
  const cfg = resolvePayPalConfig({ ...env, ...overrides });
  if (!cfg.configured) {
    return cfg;
  }

  let cachedToken = null;

  async function getAccessToken() {
    const now = Date.now();
    if (cachedToken && cachedToken.expiresAtMs - 30_000 > now) {
      return cachedToken.token;
    }

    const basicAuth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`, 'utf8').toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${cfg.baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'grant_type=client_credentials',
        signal: controller.signal
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.access_token) {
        throw Object.assign(new Error('PayPal OAuth token acquisition failed.'), {
          statusCode: 502,
          code: 'PAYPAL_AUTH_FAILED'
        });
      }
      const expiresInSec = Number(data.expires_in || 300);
      cachedToken = {
        token: data.access_token,
        expiresAtMs: now + expiresInSec * 1000
      };
      return cachedToken.token;
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error('PayPal OAuth request timed out.'), { statusCode: 504, code: 'PAYPAL_TIMEOUT' });
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiRequest({ method, path, bodyObj = null, requestId = null }) {
    const token = await getAccessToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      };
      if (requestId) headers['PayPal-Request-Id'] = requestId;

      const res = await fetchImpl(`${cfg.baseUrl}${path}`, {
        method,
        headers,
        ...(bodyObj !== null ? { body: JSON.stringify(bodyObj) } : {}),
        signal: controller.signal
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error('PayPal API request timed out.'), { statusCode: 504, code: 'PAYPAL_TIMEOUT' });
      }
      throw Object.assign(new Error('PayPal API unavailable.'), { statusCode: 502, code: 'PAYPAL_UPSTREAM_ERROR' });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    configured: true,
    environment: cfg.environment,
    baseUrl: cfg.baseUrl,
    currency: cfg.currency,
    webhookId: cfg.webhookId,
    getAccessToken,

    async createOrder({
      referenceId,
      customId,
      description,
      usdAmountString,
      returnUrl,
      cancelUrl,
      requestId
    }) {
      const payload = {
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: String(referenceId).slice(0, 256),
            custom_id: String(customId).slice(0, 127),
            description: String(description || 'BaMbooChain Order').slice(0, 127),
            amount: {
              currency_code: 'USD',
              value: String(usdAmountString)
            }
          }
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: 'BaMbooChain - Yayasan Sabumi Nusantara Jaya',
              user_action: 'PAY_NOW',
              return_url: returnUrl,
              cancel_url: cancelUrl
            }
          }
        }
      };

      const res = await apiRequest({ method: 'POST', path: '/v2/checkout/orders', bodyObj: payload, requestId });
      const approveLink = (res.data?.links || []).find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
      if (!res.ok || !res.data?.id || !approveLink) {
        throw Object.assign(new Error(res.data?.message || 'Failed to create PayPal order.'), {
          statusCode: 502,
          code: 'PAYPAL_ORDER_CREATE_FAILED'
        });
      }
      return {
        paypalOrderId: res.data.id,
        status: res.data.status,
        approveUrl: approveLink,
        raw: res.data
      };
    },

    async getOrder(paypalOrderId) {
      const res = await apiRequest({ method: 'GET', path: `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}` });
      if (!res.ok || !res.data?.id) {
        throw Object.assign(new Error('Failed to retrieve PayPal order.'), {
          statusCode: 502,
          code: 'PAYPAL_ORDER_GET_FAILED'
        });
      }
      return res.data;
    },

    async captureOrder(paypalOrderId, requestId = null) {
      const res = await apiRequest({
        method: 'POST',
        path: `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
        bodyObj: {},
        requestId
      });
      if (!res.ok || !res.data?.id) {
        const issue = res.data?.details?.[0]?.issue || res.data?.name || 'PAYPAL_CAPTURE_FAILED';
        throw Object.assign(new Error(res.data?.message || 'PayPal capture failed.'), {
          statusCode: res.status >= 400 && res.status < 500 ? 422 : 502,
          code: issue
        });
      }
      return res.data;
    },

    async refundCapture({ captureId, usdAmountString = null, noteToPayer = 'BaMbooChain Refund', requestId = null }) {
      const bodyObj = usdAmountString
        ? { amount: { value: String(usdAmountString), currency_code: 'USD' }, note_to_payer: noteToPayer }
        : { note_to_payer: noteToPayer };
      const res = await apiRequest({
        method: 'POST',
        path: `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
        bodyObj,
        requestId
      });
      if (!res.ok || !res.data?.id) {
        throw Object.assign(new Error(res.data?.message || 'PayPal refund failed.'), {
          statusCode: 502,
          code: 'PAYPAL_REFUND_FAILED'
        });
      }
      return res.data;
    },

    async verifyWebhookSignature({ headers = {}, webhookEvent }) {
      if (!cfg.webhookId) return false;
      const getHeader = (name) => {
        const lower = name.toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === lower) return Array.isArray(v) ? v[0] : v;
        }
        return undefined;
      };

      const transmissionId = getHeader('paypal-transmission-id');
      const transmissionTime = getHeader('paypal-transmission-time');
      const certUrl = getHeader('paypal-cert-url');
      const authAlgo = getHeader('paypal-auth-algo');
      const transmissionSig = getHeader('paypal-transmission-sig');

      if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig || !webhookEvent) {
        return false;
      }

      const res = await apiRequest({
        method: 'POST',
        path: '/v1/notifications/verify-webhook-signature',
        bodyObj: {
          auth_algo: authAlgo,
          cert_url: certUrl,
          transmission_id: transmissionId,
          transmission_sig: transmissionSig,
          transmission_time: transmissionTime,
          webhook_id: cfg.webhookId,
          webhook_event: webhookEvent
        }
      });

      return Boolean(res.ok && res.data?.verification_status === 'SUCCESS');
    }
  };
}
