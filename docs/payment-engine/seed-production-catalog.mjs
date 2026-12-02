#!/usr/bin/env node
/**
 * BaMbooChain Payment Engine — Production Catalog Seed Script (Hardened)
 *
 * SAFETY GUARANTEES:
 * - Defaults to DRY-RUN (zero Firestore writes).
 * - Requires --execute, --confirm-project=bamboochain-official, and OWNER_SEED_APPROVED=true.
 * - Rejects staging credentials / project mismatches (no silent fallback to staging).
 * - Performs pre-write ownership validation on marketplace_products before any write.
 * - Performs post-write read-back verification on all seeded documents.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_PROJECT_ID = 'bamboochain-official';

export function loadDraftCatalog(draftPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'production-catalog-draft.json')) {
  return JSON.parse(fs.readFileSync(draftPath, 'utf8'));
}

export function validateCredentialIsolation(credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '') {
  if (!credentialsPath) return;
  const normalized = String(credentialsPath).trim();
  if (/staging/i.test(path.basename(normalized))) {
    throw Object.assign(
      new Error('REFUSED: GOOGLE_APPLICATION_CREDENTIALS points to a staging credential file.'),
      { code: 'STAGING_CREDENTIAL_REJECTED' }
    );
  }
  if (fs.existsSync(normalized)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(normalized, 'utf8'));
      if (parsed.project_id && parsed.project_id !== EXPECTED_PROJECT_ID) {
        throw Object.assign(
          new Error(`REFUSED: Credential project_id (${parsed.project_id}) does not match ${EXPECTED_PROJECT_ID}.`),
          { code: 'CREDENTIAL_PROJECT_MISMATCH' }
        );
      }
    } catch (err) {
      if (err?.code === 'CREDENTIAL_PROJECT_MISMATCH') throw err;
    }
  }
}

export async function runProductionCatalogSeed({
  db,
  appProjectId,
  draft = loadDraftCatalog(),
  execute = false,
  confirmedProject = '',
  ownerApproved = false,
  credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
  now = new Date().toISOString(),
  log = console.log
} = {}) {
  if (draft?.targetProject !== EXPECTED_PROJECT_ID) {
    throw Object.assign(
      new Error(`REFUSED: draft.targetProject (${draft?.targetProject}) must be ${EXPECTED_PROJECT_ID}.`),
      { code: 'TARGET_PROJECT_MISMATCH' }
    );
  }

  log('=== BaMbooChain Production Catalog Seed (Hardened) ===');
  log(`Target Project : ${draft.targetProject}`);
  log(`Mode           : ${execute ? 'EXECUTE' : 'DRY-RUN (no writes)'}`);
  log(`payment_products count       : ${draft.payment_products.length}`);
  log(`marketplace_products_updates : ${draft.marketplace_products_updates.length}`);

  if (!execute) {
    log('\n[DRY-RUN] Planned payment_products writes:');
    for (const item of draft.payment_products) {
      log(
        `  - payment_products/${item.productId} | module=${item.moduleCode} | priceIdr=${item.priceIdr} | unit=${item.unit} | minOrder=${item.minOrder ?? 'n/a'} | isActive=${item.isActive} | checkoutEnabled=${item.checkoutEnabled ?? item.isActive}`
      );
    }
    log('\n[DRY-RUN] Planned marketplace_products updates (ONLY eligible YSNJ product):');
    for (const upd of draft.marketplace_products_updates) {
      log(
        `  - marketplace_products/${upd.productId} | vendor=${upd.vendor} | merchantType=${upd.merchantType} | stock=${upd.stock} | priceIdr=${upd.priceIdr}`
      );
    }
    log('\n[DRY-RUN COMPLETE] Zero writes executed.');
    return { mode: 'dry-run', verified: false, writtenCount: 0 };
  }

  if (confirmedProject !== EXPECTED_PROJECT_ID || ownerApproved !== true) {
    throw Object.assign(
      new Error(`REFUSED: Execution requires --confirm-project=${EXPECTED_PROJECT_ID} AND OWNER_SEED_APPROVED=true.`),
      { code: 'EXECUTION_APPROVAL_REQUIRED' }
    );
  }

  validateCredentialIsolation(credentialsPath);

  if (appProjectId !== EXPECTED_PROJECT_ID) {
    throw Object.assign(
      new Error(`REFUSED: Connected Firebase Admin project (${appProjectId || 'unknown'}) does not match ${EXPECTED_PROJECT_ID}.`),
      { code: 'CONNECTED_PROJECT_MISMATCH' }
    );
  }

  if (!db) {
    throw Object.assign(new Error('Firestore instance is required for execution.'), { code: 'DB_REQUIRED' });
  }

  // 1. Pre-write ownership validation BEFORE any write occurs
  for (const upd of draft.marketplace_products_updates) {
    const ref = db.collection('marketplace_products').doc(upd.productId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Object.assign(
        new Error(`ABORTED: Required YSNJ product marketplace_products/${upd.productId} does not exist.`),
        { code: 'MISSING_MARKETPLACE_PRODUCT' }
      );
    }
    const existing = snap.data() || {};
    if (existing.vendor !== upd.vendor) {
      throw Object.assign(
        new Error(`ABORTED: Ownership mismatch on marketplace_products/${upd.productId} (expected vendor=${upd.vendor}, got ${existing.vendor}).`),
        { code: 'OWNERSHIP_MISMATCH' }
      );
    }
  }

  // 2. Idempotent merge writes (no deletes, no unapproved field overwrites)
  let writtenCount = 0;
  for (const item of draft.payment_products) {
    const { approvalStatus, ...docData } = item;
    const checkoutEnabled = item.checkoutEnabled ?? item.isActive;
    await db.collection('payment_products').doc(item.productId).set(
      {
        ...docData,
        checkoutEnabled,
        updatedAt: now,
        seededFrom: 'production-catalog-draft.json'
      },
      { merge: true }
    );
    writtenCount += 1;
    log(`Seeded payment_products/${item.productId}`);
  }

  for (const upd of draft.marketplace_products_updates) {
    await db.collection('marketplace_products').doc(upd.productId).set(
      {
        merchantType: upd.merchantType,
        isYsnjProduct: upd.isYsnjProduct,
        priceIdr: upd.priceIdr,
        unit: upd.unit,
        stock: upd.stock,
        updatedAt: now
      },
      { merge: true }
    );
    writtenCount += 1;
    log(`Updated marketplace_products/${upd.productId}`);
  }

  // 3. Post-write read-back verification
  const failures = [];
  for (const item of draft.payment_products) {
    const snap = await db.collection('payment_products').doc(item.productId).get();
    if (!snap.exists) {
      failures.push(`payment_products/${item.productId}: missing after write`);
      continue;
    }
    const d = snap.data() || {};
    const expectedCheckout = item.checkoutEnabled ?? item.isActive;
    if (
      d.priceIdr !== item.priceIdr ||
      d.unit !== item.unit ||
      (d.minOrder ?? null) !== (item.minOrder ?? null) ||
      (d.minOrderUnit ?? null) !== (item.minOrderUnit ?? null) ||
      d.isActive !== item.isActive ||
      d.checkoutEnabled !== expectedCheckout
    ) {
      failures.push(`payment_products/${item.productId}: field mismatch after write`);
    }
  }

  for (const upd of draft.marketplace_products_updates) {
    const snap = await db.collection('marketplace_products').doc(upd.productId).get();
    if (!snap.exists) {
      failures.push(`marketplace_products/${upd.productId}: missing after write`);
      continue;
    }
    const d = snap.data() || {};
    if (
      d.vendor !== upd.vendor ||
      d.merchantType !== upd.merchantType ||
      d.isYsnjProduct !== upd.isYsnjProduct ||
      d.priceIdr !== upd.priceIdr ||
      d.unit !== upd.unit ||
      d.stock !== upd.stock
    ) {
      failures.push(`marketplace_products/${upd.productId}: YSNJ field mismatch after write`);
    }
  }

  if (failures.length > 0) {
    throw Object.assign(
      new Error(`POST_WRITE_VERIFICATION_FAILED: ${failures.join('; ')}`),
      { code: 'POST_WRITE_VERIFICATION_FAILED', failures }
    );
  }

  log(`Verified ${writtenCount} documents in ${appProjectId}.`);
  return { mode: 'execute', verified: true, writtenCount };
}

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const confirmProjectArg = args.find((a) => a.startsWith('--confirm-project='));
  const confirmedProject = confirmProjectArg ? confirmProjectArg.split('=')[1] : '';
  const ownerApproved = process.env.OWNER_SEED_APPROVED === 'true';

  if (!execute) {
    await runProductionCatalogSeed({ execute: false });
    return;
  }

  validateCredentialIsolation(process.env.GOOGLE_APPLICATION_CREDENTIALS || '');

  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: EXPECTED_PROJECT_ID
  });
  const db = getFirestore(app);
  const appProjectId = app.options?.projectId || '';

  await runProductionCatalogSeed({
    db,
    appProjectId,
    execute: true,
    confirmedProject,
    ownerApproved
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
