import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createFirestoreDistributedRateLimiter,
  enforceDistributedPaymentRateLimit,
  extractTrustedClientIp
} from '../api/payment/_rate-limiter.js';

function createAtomicSharedMemoryFirestore() {
  const store = new Map();
  let txChain = Promise.resolve();
  const ensureCol = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };
  return {
    _store: store,
    collection: (name) => ({
      doc: (id) => ({
        id,
        _col: name,
        async get() {
          const d = ensureCol(name).get(id);
          return { exists: d !== undefined, id, data: () => (d === undefined ? undefined : structuredClone(d)) };
        }
      })
    }),
    runTransaction(fn) {
      // Serialize transactions to model Firestore optimistic concurrency control across concurrent instances
      const next = txChain.then(async () => {
        const ops = [];
        const tx = {
          async get(ref) {
            const d = ensureCol(ref._col).get(ref.id);
            return { exists: d !== undefined, id: ref.id, data: () => (d === undefined ? undefined : structuredClone(d)) };
          },
          set(ref, data) {
            ops.push({ col: ref._col, id: ref.id, data: structuredClone(data) });
          }
        };
        const res = await fn(tx);
        for (const op of ops) {
          ensureCol(op.col).set(op.id, op.data);
        }
        return res;
      });
      txChain = next.catch(() => {});
      return next;
    }
  };
}

test('Phase 1A.2: 12 requests per UID allowed, 13th rejected (429), and separate UIDs isolated', async () => {
  const db = createAtomicSharedMemoryFirestore();
  const nowMs = 1_764_640_020_000;

  for (let i = 0; i < 12; i++) {
    const r = await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'uid_a', ip: '198.51.100.1', nowMs });
    assert.equal(r.allowed, true);
  }
  const blocked = await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'uid_a', ip: '198.51.100.2', nowMs });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'PER_MINUTE_LIMIT');
  assert.ok(blocked.retryAfterSec >= 1);

  // Different UID is not affected by uid_a's UID cap
  const uidB = await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'uid_b', ip: '198.51.100.2', nowMs });
  assert.equal(uidB.allowed, true);
});

test('Phase 1A.2: 24 requests per IP allowed across UIDs, 25th rejected', async () => {
  const db = createAtomicSharedMemoryFirestore();
  const nowMs = 1_764_640_020_000;

  for (let i = 0; i < 24; i++) {
    const r = await enforceDistributedPaymentRateLimit({ db, action: 'engine-checkout', uid: `uid_${i}`, ip: '203.0.113.50', nowMs });
    assert.equal(r.allowed, true);
  }
  const blocked = await enforceDistributedPaymentRateLimit({ db, action: 'engine-checkout', uid: 'uid_25', ip: '203.0.113.50', nowMs });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'PER_MINUTE_LIMIT');
});

test('Phase 1A.2: two separate limiter instances share state and concurrent burst never exceeds 12', async () => {
  const sharedDb = createAtomicSharedMemoryFirestore();
  const instanceA = createFirestoreDistributedRateLimiter({ db: sharedDb });
  const instanceB = createFirestoreDistributedRateLimiter({ db: sharedDb });
  const nowMs = 1_764_640_020_000;

  // Send 20 concurrent requests split evenly across instanceA and instanceB
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      enforceDistributedPaymentRateLimit({
        db: sharedDb,
        rateLimiter: i % 2 === 0 ? instanceA : instanceB,
        action: 'doku-charge',
        uid: 'uid_burst',
        ip: `192.0.2.${i + 1}`,
        nowMs
      })
    )
  );
  const allowedCount = results.filter((r) => r.allowed).length;
  const blockedCount = results.filter((r) => !r.allowed).length;
  assert.equal(allowedCount, 12);
  assert.equal(blockedCount, 8);
});

test('Phase 1A.2: TTL expireAt is set, minute window resets cleanly, and raw UID/IP are hashed', async () => {
  const db = createAtomicSharedMemoryFirestore();
  const t0 = 1_764_640_020_000;

  for (let i = 0; i < 12; i++) {
    await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'secret_uid_123', ip: '198.51.100.77', nowMs: t0 });
  }
  const blocked = await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'secret_uid_123', ip: '198.51.100.77', nowMs: t0 });
  assert.equal(blocked.allowed, false);

  // Check stored docs: hashed IDs (no raw IP/UID) and valid future expireAt Date
  const docs = [...db._store.get('payment_rate_limits').entries()];
  assert.equal(docs.length, 2);
  for (const [docId, data] of docs) {
    assert.equal(/^[a-f0-9]{64}$/.test(docId), true);
    assert.equal(docId.includes('198.51.100.77'), false);
    assert.equal(docId.includes('secret_uid_123'), false);
    assert.equal(data.expireAt instanceof Date, true);
    assert.ok(data.expireAt.getTime() > t0);
  }

  // Next minute window allows again
  const tNextMin = t0 + 60_000;
  const nextAllowed = await enforceDistributedPaymentRateLimit({ db, action: 'engine-order-create', uid: 'secret_uid_123', ip: '198.51.100.77', nowMs: tNextMin });
  assert.equal(nextAllowed.allowed, true);
});

test('Phase 1A.2: rate limiter fails closed (503) on Firestore failure and ignores spoofed x-forwarded-for', async () => {
  const brokenDb = {
    collection: () => ({ doc: () => ({}) }),
    async runTransaction() {
      throw new Error('Firestore connection error');
    }
  };
  await assert.rejects(
    () => enforceDistributedPaymentRateLimit({ db: brokenDb, action: 'engine-order-create', uid: 'u1', ip: '1.2.3.4' }),
    (err) => err.statusCode === 503 && err.code === 'RATE_LIMITER_UNAVAILABLE'
  );

  // Spoofed x-forwarded-for is ignored when x-vercel-forwarded-for or socket is present
  assert.equal(
    extractTrustedClientIp({
      headers: {
        'x-forwarded-for': '1.1.1.1',
        'x-vercel-forwarded-for': '203.0.113.99'
      }
    }),
    '203.0.113.99'
  );
  assert.equal(
    extractTrustedClientIp({
      headers: { 'x-forwarded-for': '1.1.1.1' },
      socket: { remoteAddress: '198.51.100.10' }
    }),
    '198.51.100.10'
  );

  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/payment_rate_limits\/\{docId\}[\s\S]*allow read, write: if false;/);
});
