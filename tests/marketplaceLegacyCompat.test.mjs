import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('MarketplaceContext preserves legacy Firestore UMKM CRUD & existing order compatibility', () => {
  const ctx = fs.readFileSync('src/context/MarketplaceContext.jsx', 'utf8');
  assert.match(ctx, /collection\(\s*db\s*,\s*['"]marketplace_products['"]\s*\)/);
  assert.match(ctx, /collection\(\s*db\s*,\s*['"]marketplace_orders['"]\s*\)/);
  assert.match(ctx, /const addProduct\s*=/);
  assert.match(ctx, /const updateProduct\s*=/);
  assert.match(ctx, /const deleteProduct\s*=/);
  assert.match(ctx, /const createOrder\s*=/);
});

test('firestore.rules protects YSNJ & payment ledgers while preserving UMKM product CRUD', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/marketplace_products\/\{docId\}[\s\S]*merchantType != 'ysnj'/);
  assert.match(rules, /match \/marketplace_products\/\{docId\}[\s\S]*isYsnjProduct != true/);
  assert.match(rules, /match \/marketplace_orders\/\{docId\}[\s\S]*request\.resource\.data\.provider != 'doku'/);
  assert.match(rules, /match \/marketplace_orders\/\{docId\}[\s\S]*allow update: if isServerAdmin\(\);/);
  assert.match(rules, /match \/marketplace_orders\/\{docId\}[\s\S]*allow delete: if false;/);
});

test('api/payment/[action].js preserves both Midtrans and DOKU Marketplace routes', () => {
  const router = fs.readFileSync('api/payment/[action].js', 'utf8');
  for (const route of [
    'midtrans-charge',
    'midtrans-notification',
    'midtrans-orchestration',
    'doku-order-create',
    'doku-charge',
    'doku-status',
    'doku-notification',
    'engine-order-create',
    'engine-checkout',
    'engine-status'
  ]) {
    assert.ok(router.includes(route), `Missing payment route: ${route}`);
  }
});

test('Marketplace chat auto-reply, real-time unread notifications, and handleCheckout shipping rates are wired', () => {
  const aiProxy = fs.readFileSync('api/_utils/aiProxy.js', 'utf8');
  assert.match(aiProxy, /case 'marketplace_cs':/);
  assert.match(aiProxy, /marketplace_cs:\s*\{/);

  const ctx = fs.readFileSync('src/context/MarketplaceContext.jsx', 'utf8');
  assert.match(ctx, /const markChatRead\s*=/);
  assert.match(ctx, /const triggerAdminAutoReply\s*=/);
  assert.match(ctx, /unreadByAdmin/);
  assert.match(ctx, /unreadByBuyer/);
  assert.match(ctx, /needsHumanAdmin/);

  const page = fs.readFileSync('src/pages/bamboochain/MarketplacePage.jsx', 'utf8');
  assert.match(page, /onClick=\{handleCheckout\}/);
  assert.match(page, /fetchShippingRates/);
  assert.match(page, /adminUnreadCount/);
  assert.match(page, /buyerUnreadCount/);
  assert.match(page, /Auto-Reply Admin/);
});

test('MarketplaceContext authorizes orders strictly via Firebase ID token claims and handles account switching', async () => {
  const ctx = fs.readFileSync('src/context/MarketplaceContext.jsx', 'utf8');
  assert.doesNotMatch(ctx, /sultanbantam/);
  assert.doesNotMatch(ctx, /user\.username\s*===/);
  assert.doesNotMatch(ctx, /user\.email\s*===/);
  assert.match(ctx, /subscribeMarketplaceOrdersWithClaims/);

  const { hasServerAdminClaim, subscribeMarketplaceOrdersWithClaims } = await import('../src/utils/marketplaceOrderAuth.js');

  assert.equal(hasServerAdminClaim({}), false);
  assert.equal(hasServerAdminClaim({ admin: false, role: 'user' }), false);
  assert.equal(hasServerAdminClaim({ admin: true }), true);
  assert.equal(hasServerAdminClaim({ role: 'admin_yayasan' }), true);

  let authCb = null;
  let activeUnsubs = 0;
  const queriesSeen = [];
  const ordersDelivered = [];

  const mockDocs = [
    { id: 'kAykdJd6QEkLE6UG1SGK', data: () => ({ userId: '3vGeEPRqYeS7cjPhrnSEYVn1YMC2', createdAt: { seconds: 100 } }) },
    { id: 'other_ord_1', data: () => ({ userId: 'other_uid', createdAt: { seconds: 200 } }) }
  ];

  const unsubAll = subscribeMarketplaceOrdersWithClaims({
    auth: {},
    db: {},
    collection: (_db, name) => ({ name }),
    query: (col, ...ops) => ({ col: col.name, ops }),
    where: (field, op, value) => ({ type: 'where', field, op, value }),
    orderBy: (field, dir) => ({ type: 'orderBy', field, dir }),
    onIdTokenChangedFn: (_auth, cb) => {
      authCb = cb;
      return () => {};
    },
    getIdTokenResultFn: async (fbUser) => ({ claims: fbUser.claims || {} }),
    onSnapshot: (q, onNext) => {
      queriesSeen.push(q);
      activeUnsubs += 1;
      const whereOp = q.ops.find((o) => o.type === 'where');
      const filtered = whereOp
        ? mockDocs.filter((d) => d.data()[whereOp.field] === whereOp.value)
        : mockDocs;
      onNext({ docs: filtered });
      return () => { activeUnsubs -= 1; };
    },
    onOrders: (ords) => ordersDelivered.push(ords),
    onError: () => {}
  });

  // 1. User without admin claims sees ONLY their own order
  await authCb({ uid: '3vGeEPRqYeS7cjPhrnSEYVn1YMC2', claims: {} });
  assert.equal(queriesSeen.length, 1);
  assert.deepEqual(queriesSeen[0].ops, [{ type: 'where', field: 'userId', op: '==', value: '3vGeEPRqYeS7cjPhrnSEYVn1YMC2' }]);
  assert.deepEqual(ordersDelivered.at(-1).map((o) => o.id), ['kAykdJd6QEkLE6UG1SGK']);

  // 2. Switch to admin with admin: true -> previous listener cleaned up, sees all orders
  await authCb({ uid: 'admin_1', claims: { admin: true } });
  assert.equal(activeUnsubs, 1);
  assert.equal(queriesSeen[1].ops[0].type, 'orderBy');
  assert.equal(ordersDelivered.at(-1).length, 2);

  // 3. Switch to admin with role: 'admin_yayasan' -> sees all orders
  await authCb({ uid: 'admin_2', claims: { role: 'admin_yayasan' } });
  assert.equal(activeUnsubs, 1);
  assert.equal(queriesSeen[2].ops[0].type, 'orderBy');
  assert.equal(ordersDelivered.at(-1).length, 2);

  // 4. Sign out -> listener cleaned up, orders cleared
  await authCb(null);
  assert.equal(activeUnsubs, 0);
  assert.deepEqual(ordersDelivered.at(-1), []);

  unsubAll();
});
