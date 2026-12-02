import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadDraftCatalog,
  runProductionCatalogSeed
} from '../docs/payment-engine/seed-production-catalog.mjs';

function createMockFirestore(initial = {}) {
  const store = {};
  for (const [col, docs] of Object.entries(initial)) {
    store[col] = new Map(Object.entries(docs).map(([id, data]) => [id, structuredClone(data)]));
  }
  const ensureCol = (col) => {
    if (!store[col]) store[col] = new Map();
    return store[col];
  };
  return {
    store,
    collection(colName) {
      return {
        doc(docId) {
          return {
            async get() {
              const col = ensureCol(colName);
              if (!col.has(docId)) return { exists: false, id: docId, data: () => undefined };
              return { exists: true, id: docId, data: () => structuredClone(col.get(docId)) };
            },
            async set(data, opts = {}) {
              const col = ensureCol(colName);
              const prev = opts.merge && col.has(docId) ? col.get(docId) : {};
              col.set(docId, { ...prev, ...structuredClone(data) });
            }
          };
        }
      };
    }
  };
}

test('seed script dry-run executes zero writes', async () => {
  const db = createMockFirestore();
  const res = await runProductionCatalogSeed({ db, execute: false, log: () => {} });
  assert.equal(res.mode, 'dry-run');
  assert.equal(res.writtenCount, 0);
  assert.equal(db.store.payment_products, undefined);
});

test('seed script rejects project mismatch and staging credentials', async () => {
  const draft = loadDraftCatalog();
  const db = createMockFirestore({
    marketplace_products: {
      ETkLTAtROgItmo4YBSwI: { vendor: 'admin_yayasan', name: 'Bibit' }
    }
  });

  await assert.rejects(
    () => runProductionCatalogSeed({
      db,
      appProjectId: 'bamboochain-staging',
      draft,
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: '',
      log: () => {}
    }),
    (err) => err.code === 'CONNECTED_PROJECT_MISMATCH'
  );

  await assert.rejects(
    () => runProductionCatalogSeed({
      db,
      appProjectId: 'bamboochain-official',
      draft: { ...draft, targetProject: 'bamboochain-staging' },
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: '',
      log: () => {}
    }),
    (err) => err.code === 'TARGET_PROJECT_MISMATCH'
  );

  await assert.rejects(
    () => runProductionCatalogSeed({
      db,
      appProjectId: 'bamboochain-official',
      draft,
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: 'bamboochain-staging-firebase-adminsdk-fbsvc-c28d183e31.json',
      log: () => {}
    }),
    (err) => err.code === 'STAGING_CREDENTIAL_REJECTED'
  );
});

test('seed script aborts before any write on missing marketplace product or ownership mismatch', async () => {
  const draft = loadDraftCatalog();

  const missingDb = createMockFirestore({ marketplace_products: {} });
  await assert.rejects(
    () => runProductionCatalogSeed({
      db: missingDb,
      appProjectId: 'bamboochain-official',
      draft,
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: '',
      log: () => {}
    }),
    (err) => err.code === 'MISSING_MARKETPLACE_PRODUCT'
  );
  assert.equal(missingDb.store.payment_products, undefined);

  const wrongOwnerDb = createMockFirestore({
    marketplace_products: {
      ETkLTAtROgItmo4YBSwI: { vendor: 'founder', name: 'PERPUBI item' }
    }
  });
  await assert.rejects(
    () => runProductionCatalogSeed({
      db: wrongOwnerDb,
      appProjectId: 'bamboochain-official',
      draft,
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: '',
      log: () => {}
    }),
    (err) => err.code === 'OWNERSHIP_MISMATCH'
  );
  assert.equal(wrongOwnerDb.store.payment_products, undefined);
});

test('seed script executes idempotently, preserves other merchants, and verifies post-write state', async () => {
  const draft = loadDraftCatalog();
  const db = createMockFirestore({
    marketplace_products: {
      ETkLTAtROgItmo4YBSwI: { vendor: 'admin_yayasan', shopId: 'admin_yayasan', title: 'BMC140', extraField: 'keep-me' },
      '3R5EPchbi4tvTrFTgvNO': { vendor: 'founder', priceIdr: 3500000, stock: null }
    }
  });

  const res = await runProductionCatalogSeed({
    db,
    appProjectId: 'bamboochain-official',
    draft,
    execute: true,
    confirmedProject: 'bamboochain-official',
    ownerApproved: true,
    credentialsPath: '',
    log: () => {}
  });
  assert.equal(res.mode, 'execute');
  assert.equal(res.verified, true);
  assert.equal(res.writtenCount, 13);

  const ysnj = db.store.marketplace_products.get('ETkLTAtROgItmo4YBSwI');
  assert.equal(ysnj.merchantType, 'ysnj');
  assert.equal(ysnj.stock, 50000);
  assert.equal(ysnj.priceIdr, 100000);
  assert.equal(ysnj.extraField, 'keep-me');

  const other = db.store.marketplace_products.get('3R5EPchbi4tvTrFTgvNO');
  assert.equal(other.vendor, 'founder');
  assert.equal(other.priceIdr, 3500000);
  assert.equal(other.stock, null);

  const pbl = db.store.payment_products.get('PO-PBL-03');
  assert.equal(pbl.isActive, false);
  assert.equal(pbl.checkoutEnabled, false);

  // Simulate post-write verification failure when a doc is mutated unexpectedly
  const origCollection = db.collection.bind(db);
  const corruptDb = {
    collection(name) {
      const col = origCollection(name);
      return {
        doc(id) {
          const d = col.doc(id);
          return {
            get: () => d.get(),
            async set(data, opts) {
              await d.set(data, opts);
              if (name === 'payment_products' && id === 'PO-BBB-01') {
                await d.set({ priceIdr: 1 }, { merge: true });
              }
            }
          };
        }
      };
    }
  };

  await assert.rejects(
    () => runProductionCatalogSeed({
      db: corruptDb,
      appProjectId: 'bamboochain-official',
      draft,
      execute: true,
      confirmedProject: 'bamboochain-official',
      ownerApproved: true,
      credentialsPath: '',
      log: () => {}
    }),
    (err) => err.code === 'POST_WRITE_VERIFICATION_FAILED'
  );
});
