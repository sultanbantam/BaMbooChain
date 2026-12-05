import { randomUUID } from 'node:crypto';

export const DEFAULT_FX_MAX_STALENESS_SECONDS = 86_400; // 24h for daily reference feeds (override lower for paid tick feeds)
export const DEFAULT_FX_REFRESH_INTERVAL_SECONDS = 300; // 5 min short server cache
export const DEFAULT_FX_MAX_RATE_DEVIATION_PERCENT = 10;
export const DEFAULT_FX_QUOTE_TTL_SECONDS = 300; // 5 min customer quote validity

const FX_PROVIDER_META = Object.freeze({
  open_er_api: {
    id: 'open_er_api',
    label: 'ExchangeRate-API (Open Reference)',
    updateFrequency: 'Periodic daily reference (UTC)'
  },
  frankfurter: {
    id: 'frankfurter',
    label: 'Frankfurter (European Central Bank)',
    updateFrequency: 'Daily ECB reference rate'
  },
  exchangerate_api: {
    id: 'exchangerate_api',
    label: 'ExchangeRate-API (Commercial)',
    updateFrequency: 'Periodic / hourly market reference'
  },
  currencyapi: {
    id: 'currencyapi',
    label: 'CurrencyAPI (Commercial)',
    updateFrequency: 'Periodic / near-real-time market reference'
  }
});

let cachedFxEntry = null;

export function clearFxCache() {
  cachedFxEntry = null;
}

function parsePositiveNumber(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function roundUsdHalfUp(idrAmount, usdIdrRate) {
  const idr = Number(idrAmount);
  const rate = Number(usdIdrRate);
  if (!Number.isFinite(idr) || idr <= 0) {
    throw Object.assign(new Error('Invalid IDR amount for FX conversion.'), { statusCode: 422, code: 'INVALID_IDR_AMOUNT' });
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    throw Object.assign(new Error('Invalid USD/IDR exchange rate.'), { statusCode: 503, code: 'FX_INVALID_RATE' });
  }
  const rawUsd = idr / rate;
  const rounded = Math.round((rawUsd + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(rounded) || rounded < 0.01) {
    throw Object.assign(new Error('Converted USD amount is below PayPal minimum ($0.01).'), {
      statusCode: 422,
      code: 'USD_AMOUNT_TOO_SMALL'
    });
  }
  return {
    usdAmount: rounded,
    usdAmountString: rounded.toFixed(2),
    roundingPolicy: 'HALF_UP_2DP'
  };
}

async function fetchSingleFxProvider({ providerId, apiKey = '', fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!FX_PROVIDER_META[id]) {
    throw Object.assign(new Error(`Unsupported FX provider: ${providerId}`), { statusCode: 503, code: 'FX_UNSUPPORTED_PROVIDER' });
  }

  let url;
  if (id === 'open_er_api') {
    url = 'https://open.er-api.com/v6/latest/USD';
  } else if (id === 'frankfurter') {
    url = 'https://api.frankfurter.app/latest?from=USD&to=IDR';
  } else if (id === 'exchangerate_api') {
    if (!apiKey) throw Object.assign(new Error('FX API key missing for exchangerate_api.'), { statusCode: 503, code: 'FX_API_KEY_MISSING' });
    url = `https://v6.exchangerate-api.com/v6/${encodeURIComponent(apiKey)}/pair/USD/IDR`;
  } else if (id === 'currencyapi') {
    if (!apiKey) throw Object.assign(new Error('FX API key missing for currencyapi.'), { statusCode: 503, code: 'FX_API_KEY_MISSING' });
    url = `https://api.currencyapi.com/v3/latest?apikey=${encodeURIComponent(apiKey)}&base_currency=USD&currencies=IDR`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: 'GET', signal: controller.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      throw Object.assign(new Error(`FX provider ${id} returned HTTP ${res.status}`), { statusCode: 503, code: 'FX_PROVIDER_ERROR' });
    }

    let rate;
    let providerTimestamp;
    if (id === 'open_er_api') {
      if (data.result !== 'success') throw Object.assign(new Error('FX open_er_api error'), { statusCode: 503, code: 'FX_PROVIDER_ERROR' });
      rate = Number(data.rates?.IDR);
      providerTimestamp = data.time_last_update_unix
        ? new Date(Number(data.time_last_update_unix) * 1000).toISOString()
        : (data.time_last_update_utc ? new Date(data.time_last_update_utc).toISOString() : null);
    } else if (id === 'frankfurter') {
      rate = Number(data.rates?.IDR);
      providerTimestamp = data.date ? new Date(`${data.date}T15:00:00Z`).toISOString() : null;
    } else if (id === 'exchangerate_api') {
      if (data.result !== 'success') throw Object.assign(new Error('FX exchangerate_api error'), { statusCode: 503, code: 'FX_PROVIDER_ERROR' });
      rate = Number(data.conversion_rate);
      providerTimestamp = data.time_last_update_unix ? new Date(Number(data.time_last_update_unix) * 1000).toISOString() : null;
    } else if (id === 'currencyapi') {
      rate = Number(data.data?.IDR?.value);
      providerTimestamp = data.meta?.last_updated_at ? new Date(data.meta.last_updated_at).toISOString() : null;
    }

    if (!Number.isFinite(rate) || rate < 1000 || rate > 100000) {
      throw Object.assign(new Error(`FX provider ${id} returned invalid USD/IDR rate: ${rate}`), {
        statusCode: 503,
        code: 'FX_INVALID_RATE'
      });
    }
    if (!providerTimestamp || Number.isNaN(new Date(providerTimestamp).getTime())) {
      throw Object.assign(new Error(`FX provider ${id} returned missing or invalid timestamp.`), {
        statusCode: 503,
        code: 'FX_INVALID_TIMESTAMP'
      });
    }

    return {
      providerId: id,
      providerLabel: FX_PROVIDER_META[id].label,
      updateFrequency: FX_PROVIDER_META[id].updateFrequency,
      rate,
      providerTimestamp
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error(`FX provider ${id} timed out.`), { statusCode: 504, code: 'FX_TIMEOUT' });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getLatestUsdIdrRate({
  env = process.env,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
  forceRefresh = false,
  referenceRate = null
} = {}) {
  const nowDate = clock();
  const nowMs = nowDate.getTime();
  const maxStalenessSec = parsePositiveNumber(env.FX_MAX_STALENESS_SECONDS, DEFAULT_FX_MAX_STALENESS_SECONDS);
  const refreshIntervalSec = parsePositiveNumber(env.FX_REFRESH_INTERVAL_SECONDS, DEFAULT_FX_REFRESH_INTERVAL_SECONDS);
  const maxDeviationPct = parsePositiveNumber(env.FX_MAX_RATE_DEVIATION_PERCENT, DEFAULT_FX_MAX_RATE_DEVIATION_PERCENT);

  if (
    !forceRefresh &&
    cachedFxEntry &&
    nowMs - cachedFxEntry.fetchedAtMs < refreshIntervalSec * 1000 &&
    nowMs - new Date(cachedFxEntry.data.providerTimestamp).getTime() <= maxStalenessSec * 1000
  ) {
    return cachedFxEntry.data;
  }

  const primaryProvider = String(env.FX_PRIMARY_PROVIDER || 'open_er_api').trim().toLowerCase();
  const primaryApiKey = String(env.FX_PRIMARY_API_KEY || '').trim();
  const secondaryProvider = String(env.FX_SECONDARY_PROVIDER || 'frankfurter').trim().toLowerCase();
  const secondaryApiKey = String(env.FX_SECONDARY_API_KEY || '').trim();

  let chosen = null;
  let primaryError = null;

  try {
    chosen = await fetchSingleFxProvider({ providerId: primaryProvider, apiKey: primaryApiKey, fetchImpl });
  } catch (err) {
    primaryError = err;
  }

  if (!chosen && secondaryProvider && secondaryProvider !== primaryProvider) {
    try {
      chosen = await fetchSingleFxProvider({ providerId: secondaryProvider, apiKey: secondaryApiKey, fetchImpl });
    } catch {
      throw primaryError || Object.assign(new Error('All FX providers failed.'), { statusCode: 503, code: 'FX_UNAVAILABLE' });
    }
  }

  if (!chosen) {
    throw primaryError || Object.assign(new Error('FX provider unavailable.'), { statusCode: 503, code: 'FX_UNAVAILABLE' });
  }

  // Staleness check (never silently fall back to stale rate)
  const ageSec = (nowMs - new Date(chosen.providerTimestamp).getTime()) / 1000;
  if (ageSec > maxStalenessSec || ageSec < -300) {
    throw Object.assign(
      new Error(`FX rate from ${chosen.providerId} is stale (${Math.round(ageSec)}s old > ${maxStalenessSec}s max).`),
      { statusCode: 503, code: 'FX_RATE_STALE' }
    );
  }

  // Abnormal rate deviation check against referenceRate or previous cached rate
  const baselineRate = Number.isFinite(Number(referenceRate)) && Number(referenceRate) > 0
    ? Number(referenceRate)
    : cachedFxEntry?.data?.rate;
  if (baselineRate) {
    const deviationPct = (Math.abs(chosen.rate - baselineRate) / baselineRate) * 100;
    if (deviationPct > maxDeviationPct) {
      throw Object.assign(
        new Error(`Abnormal USD/IDR FX rate deviation detected (${deviationPct.toFixed(2)}% > ${maxDeviationPct}%).`),
        { statusCode: 503, code: 'FX_ABNORMAL_RATE_DEVIATION' }
      );
    }
  }

  const result = {
    pair: 'USD/IDR',
    rate: chosen.rate,
    fxProvider: chosen.providerId,
    fxProviderLabel: chosen.providerLabel,
    updateFrequency: chosen.updateFrequency,
    providerTimestamp: chosen.providerTimestamp,
    retrievedAt: nowDate.toISOString(),
    maxStalenessSeconds: maxStalenessSec
  };

  cachedFxEntry = { fetchedAtMs: nowMs, data: result };
  return result;
}

export async function createPayPalFxQuote({
  idrAmount,
  env = process.env,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
  forceRefresh = true,
  referenceRate = null
} = {}) {
  const rateInfo = await getLatestUsdIdrRate({ env, fetchImpl, clock, forceRefresh, referenceRate });
  const converted = roundUsdHalfUp(idrAmount, rateInfo.rate);
  const nowDate = clock();
  const quoteTtlSec = parsePositiveNumber(env.FX_QUOTE_TTL_SECONDS, DEFAULT_FX_QUOTE_TTL_SECONDS);
  const quoteExpiresAt = new Date(nowDate.getTime() + quoteTtlSec * 1000).toISOString();

  return {
    quoteId: `fxq_${randomUUID().replaceAll('-', '').slice(0, 16)}`,
    originalIdrAmount: Number(idrAmount),
    convertedUsdAmount: converted.usdAmount,
    usdAmountString: converted.usdAmountString,
    currency: 'USD',
    exchangeRate: rateInfo.rate,
    fxProvider: rateInfo.fxProvider,
    fxProviderLabel: rateInfo.fxProviderLabel,
    updateFrequency: rateInfo.updateFrequency,
    providerTimestamp: rateInfo.providerTimestamp,
    quotedAt: nowDate.toISOString(),
    quoteExpiresAt,
    roundingPolicy: converted.roundingPolicy,
    serviceFeeUsd: 0
  };
}
