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
