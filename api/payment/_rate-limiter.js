import { createHash } from 'node:crypto';

const hashKey = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

const normalizeIp = (raw) => {
  if (typeof raw !== 'string') return '';
  const candidate = raw.split(',')[0].trim();
  if (!candidate || candidate.length > 64) return '';
  if (!/^[a-fA-F0-9.:]+$/.test(candidate)) return '';
  return candidate;
};

/**
 * Extracts client IP using Vercel's trusted edge proxy header (`x-vercel-forwarded-for`)
 * or `x-real-ip` / socket address, avoiding client-spoofable `x-forwarded-for`.
 */
export function extractTrustedClientIp(req) {
  const headers = req?.headers || {};
  const vercelFwd = headers['x-vercel-forwarded-for'] || headers['X-Vercel-Forwarded-For'];
  const fromVercel = normalizeIp(Array.isArray(vercelFwd) ? vercelFwd[0] : vercelFwd);
  if (fromVercel) return fromVercel;

  const realIp = headers['x-real-ip'] || headers['X-Real-Ip'];
  const fromReal = normalizeIp(Array.isArray(realIp) ? realIp[0] : realIp);
  if (fromReal) return fromReal;

  const fromSocket = normalizeIp(req?.socket?.remoteAddress || req?.ip || '');
  return fromSocket || 'unknown';
}

/**
 * Distributed atomic fixed-window rate limiter backed by Firestore transactions.
 * Stores only SHA-256 hashed keys and automatic TTL `expireAt` timestamps.
 */
export function createFirestoreDistributedRateLimiter({ db, collectionName = 'payment_rate_limits' }) {
  return {
    async checkAndConsume({ key, perMinuteLimit, perHourLimit, nowMs = Date.now() }) {
      if (!db || typeof db.runTransaction !== 'function') {
        throw Object.assign(new Error('Distributed rate limiter unavailable.'), {
          statusCode: 503,
          code: 'RATE_LIMITER_UNAVAILABLE'
        });
      }

      const minBucket = Math.floor(nowMs / 60_000);
      const hourBucket = Math.floor(nowMs / 3_600_000);
      const docRef = db.collection(collectionName).doc(hashKey(key));

      try {
        return await db.runTransaction(async (tx) => {
          const snap = await tx.get(docRef);
          const cur = snap.exists ? snap.data() : {};

          const curMinCount = cur.minBucket === minBucket ? Number(cur.minCount || 0) : 0;
          const curHourCount = cur.hourBucket === hourBucket ? Number(cur.hourCount || 0) : 0;

          if (curMinCount >= perMinuteLimit) {
            const nextMinMs = (minBucket + 1) * 60_000;
            const retryAfterSec = Math.max(1, Math.ceil((nextMinMs - nowMs) / 1000));
            return { allowed: false, reason: 'PER_MINUTE_LIMIT', retryAfterSec };
          }
          if (curHourCount >= perHourLimit) {
            const nextHourMs = (hourBucket + 1) * 3_600_000;
            const retryAfterSec = Math.max(1, Math.ceil((nextHourMs - nowMs) / 1000));
            return { allowed: false, reason: 'PER_HOUR_LIMIT', retryAfterSec };
          }

          const nextMinCount = curMinCount + 1;
          const nextHourCount = curHourCount + 1;
          const expireAt = new Date((hourBucket + 1) * 3_600_000 + 60_000);

          tx.set(docRef, {
            minBucket,
            minCount: nextMinCount,
            hourBucket,
            hourCount: nextHourCount,
            expireAt,
            updatedAt: new Date(nowMs).toISOString()
          });

          return {
            allowed: true,
            remainingMinute: perMinuteLimit - nextMinCount,
            remainingHour: perHourLimit - nextHourCount
          };
        });
      } catch (err) {
        if (err?.statusCode === 503) throw err;
        throw Object.assign(new Error('Distributed rate limiter failed closed.'), {
          statusCode: 503,
          code: 'RATE_LIMITER_UNAVAILABLE'
        });
      }
    }
  };
}

export async function enforceDistributedPaymentRateLimit({
  db,
  rateLimiter = null,
  action,
  uid,
  ip,
  nowMs = Date.now()
}) {
  const limiter = rateLimiter || createFirestoreDistributedRateLimiter({ db });
  const uidCheck = await limiter.checkAndConsume({
    key: `pay_uid:${action}:${uid}`,
    perMinuteLimit: 12,
    perHourLimit: 100,
    nowMs
  });
  if (!uidCheck.allowed) return uidCheck;

  const ipCheck = await limiter.checkAndConsume({
    key: `pay_ip:${action}:${ip || 'unknown'}`,
    perMinuteLimit: 24,
    perHourLimit: 200,
    nowMs
  });
  return ipCheck;
}
