import { execSync } from 'node:child_process';

const SOURCE_PROJECT = 'bamboochain-official';
const TARGET_PROJECT = 'bamboochain-staging';

if (SOURCE_PROJECT !== 'bamboochain-official' || TARGET_PROJECT !== 'bamboochain-staging') {
  throw new Error('SAFETY ABORT: Invalid source or target project.');
}

const isApply = process.argv.includes('--apply');

function getAccessToken() {
  return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
}

async function fetchRawDocs(token, project, col) {
  const docs = [];
  let pageToken = '';
  while (true) {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${col}?pageSize=200${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': project },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Fetch ${project}/${col} failed: HTTP ${res.status} ${JSON.stringify(data)}`);
    for (const d of data.documents || []) {
      docs.push({
        id: d.name.split('/').pop(),
        fields: d.fields || {},
      });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return docs;
}

function decodeVal(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeVal);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, mv] of Object.entries(v.mapValue.fields || {})) out[k] = decodeVal(mv);
    return out;
  }
  return undefined;
}

function decodeDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = decodeVal(v);
  return out;
}

async function checkImageUrl(url) {
  if (!url || typeof url !== 'string') return 'MISSING';
  if (url.startsWith('data:image/')) return 'DATA_URI_OK';
  if (url.startsWith('blob:')) return 'BLOB_URL_EPHEMERAL';
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const r = await fetch(url, { method: 'HEAD' });
      return `HTTP_${r.status}`;
    } catch (e) {
      return `FETCH_ERR_${e.message}`;
    }
  }
  return `LOCAL_PATH:${url}`;
}

async function upsertRawDoc(token, col, docId, fields) {
  // Safety guard: NEVER write to Production
  const url = `https://firestore.googleapis.com/v1/projects/${TARGET_PROJECT}/databases/(default)/documents/${col}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-goog-user-project': TARGET_PROJECT,
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Upsert ${TARGET_PROJECT}/${col}/${docId} failed: HTTP ${res.status} ${err}`);
  }
}

async function deleteRawDoc(token, col, docId) {
  // Safety guard: NEVER delete from Production
  const url = `https://firestore.googleapis.com/v1/projects/${TARGET_PROJECT}/databases/(default)/documents/${col}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-goog-user-project': TARGET_PROJECT,
    },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Delete ${TARGET_PROJECT}/${col}/${docId} failed: HTTP ${res.status} ${err}`);
  }
}

async function main() {
  const token = getAccessToken();
  const prodProducts = await fetchRawDocs(token, SOURCE_PROJECT, 'marketplace_products');
  const stgProducts = await fetchRawDocs(token, TARGET_PROJECT, 'marketplace_products');
  const prodShops = await fetchRawDocs(token, SOURCE_PROJECT, 'marketplace_shops');
  const stgShops = await fetchRawDocs(token, TARGET_PROJECT, 'marketplace_shops');

  const prodProdIds = new Set(prodProducts.map((d) => d.id));
  const stgProdIds = new Set(stgProducts.map((d) => d.id));
  const prodShopIds = new Set(prodShops.map((d) => d.id));
  const stgShopIds = new Set(stgShops.map((d) => d.id));

  const missingProducts = prodProducts.filter((d) => !stgProdIds.has(d.id));
  const extraStagingProducts = stgProducts.filter((d) => !prodProdIds.has(d.id));
  const missingShops = prodShops.filter((d) => !stgShopIds.has(d.id));
  const extraStagingShops = stgShops.filter((d) => !prodShopIds.has(d.id));

  console.log(`MODE: ${isApply ? 'APPLY (WRITING TO STAGING ONLY)' : 'DRY-RUN (READ-ONLY)'}`);
  console.log(`Production (${SOURCE_PROJECT}): ${prodProducts.length} products, ${prodShops.length} shops`);
  console.log(`Staging    (${TARGET_PROJECT}): ${stgProducts.length} products, ${stgShops.length} shops`);
  console.log(`Missing in Staging: ${missingProducts.length} products, ${missingShops.length} shops`);
  console.log(`Extra/Test in Staging: ${extraStagingProducts.length} products, ${extraStagingShops.length} shops`);

  console.log('\n--- PRODUCTION CATALOG & IMAGE CHECK ---');
  const imgStats = {};
  for (const doc of prodProducts) {
    const p = decodeDoc(doc);
    const primaryImg = p.img || p.image || (Array.isArray(p.images) ? p.images[0] : undefined);
    const imgStatus = await checkImageUrl(primaryImg);
    imgStats[imgStatus] = (imgStats[imgStatus] || 0) + 1;
    console.log(JSON.stringify({
      id: doc.id,
      name: p.name,
      category: p.category,
      priceIdr: p.priceIdr,
      price: p.price,
      stock: p.stock ?? null,
      status: p.status ?? null,
      vendor: p.vendor ?? null,
      shopId: p.shopId ?? null,
      imgStatus,
    }));
  }
  console.log('IMAGE_SUMMARY:', JSON.stringify(imgStats));

  if (!isApply) {
    console.log('\nDry-run complete. Pass --apply to synchronize Staging with Production.');
    return;
  }

  console.log(`\nSynchronizing ${prodShops.length} shops to ${TARGET_PROJECT}...`);
  for (const shop of prodShops) {
    await upsertRawDoc(token, 'marketplace_shops', shop.id, shop.fields);
  }
  for (const extra of extraStagingShops) {
    await deleteRawDoc(token, 'marketplace_shops', extra.id);
    console.log(`Removed extra Staging shop: marketplace_shops/${extra.id}`);
  }

  console.log(`Synchronizing ${prodProducts.length} products to ${TARGET_PROJECT}...`);
  for (const prod of prodProducts) {
    await upsertRawDoc(token, 'marketplace_products', prod.id, prod.fields);
  }
  for (const extra of extraStagingProducts) {
    await deleteRawDoc(token, 'marketplace_products', extra.id);
    console.log(`Removed extra/test Staging product: marketplace_products/${extra.id}`);
  }

  const finalProducts = await fetchRawDocs(token, TARGET_PROJECT, 'marketplace_products');
  const finalShops = await fetchRawDocs(token, TARGET_PROJECT, 'marketplace_shops');
  console.log(`\nSYNC COMPLETE: ${TARGET_PROJECT} now has ${finalProducts.length} products and ${finalShops.length} shops.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
