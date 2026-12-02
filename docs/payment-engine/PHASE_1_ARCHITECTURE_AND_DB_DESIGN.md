# BaMbooChain Payment Engine — Phase 1 Architecture, Database, Migration & Impact Design

**Date:** 2026-12-02  
**Status:** Phase 1 Design Specification (Pre-Implementation Review)  
**Scope:** Centralized Payment Engine on `api/payment/[action].js` (Vercel Hobby `<= 12` functions) + DOKU Checkout API (`CREDIT_CARD`, `VIRTUAL_ACCOUNT_BCA`; `QRIS` disabled until activated & verified)  
**Protected Systems:** Midtrans, BMC token/staking/airdrop/referral, KoDiBa, Free Modules (`Membership`, `Careers`, `Plantation`, `SupplyChain`, `Guano`), Production DB (`bamboochain-official`)

---

## 1. Desain Arsitektur Terpusat

Seluruh logika pembayaran tetap berada di bawah **satu** router dinamis Vercel yang sudah ada (`api/payment/[action].js`) sehingga jumlah Vercel Serverless Functions tetap **`12 / 12`**. Helper internal menggunakan awalan `_` agar tidak dihitung sebagai Serverless Function terpisah oleh Vercel.

```text
BaMbooChain Frontend (Marketplace, Events, Cibarani, Academy, BoomBoom, Pre-Order, AdminPortal)
   │
   ▼  (Firebase Auth ID Token + Idempotency-Key)
api/payment/[action].js  (bodyParser: false, single-read Buffer, CORS, per-UID rate limit)
   │
   ├── Legacy / Existing Routes (Tetap Dipertahankan 100%)
   │     ├── midtrans-charge / midtrans-notification / midtrans-orchestration
   │     └── doku-order-create / doku-charge / doku-status / doku-notification
   │
   └── Centralized Payment Engine Actions (Baru, Additive)
         ├── engine-order-create     ──▶ _payment-engine.js (Order & Server-Side Pricing)
         ├── engine-checkout         ──▶ _doku-client.js (createDokuClient - Single DOKU Adapter)
         ├── engine-status           ──▶ _payment-engine.js + DOKU Status Inquiry
         ├── admin-payments          ──▶ _reconciliation.js (AdminPortalPage RBAC)
         ├── admin-reconciliation    ──▶ _reconciliation.js (Mismatch Detection)
         └── admin-retry-fulfillment ──▶ _fulfillment-adapters.js (Idempotent Module Fulfillment)
```

### Komponen Inti (di `api/payment/`)
1. **`_doku-client.js` (Single DOKU Adapter — Existing, Reused):**
   - Mendukung `DOKU_ENV=sandbox` (`https://api-sandbox.doku.com`) dan `DOKU_ENV=production` (`https://api.doku.com`).
   - Mempertahankan `payment_method_types` default `['CREDIT_CARD', 'VIRTUAL_ACCOUNT_BCA']` (QRIS tidak diekspos sebelum diaktifkan & diuji).
   - Tidak mengubah kode/konfigurasi MCC merchant.
2. **`_payment-engine.js` (Central Payment Orchestrator — Baru):**
   - Menangani order terpusat (`payment_orders`) untuk modul non-marketplace yang disetujui (`events`, `cibarani_booking`, `cibarani_products`, `academy`, `boomboom`, `b2b_preorder`) dengan harga tervalidasi server dari `payment_products` atau koleksi sumber terpercaya (`community_events`, `academy_courses`, dll.).
   - Terintegrasi dengan `payment_intents`, `provider_transactions`, `webhook_events`, dan `doku-notification` (raw-body HMAC-SHA256 verification + independent Status Inquiry).
3. **`_fulfillment-adapters.js` (Idempotent Module Fulfillment — Baru):**
   - Dipanggil **hanya satu kali** secara idempoten oleh backend setelah webhook valid / Status Inquiry terverifikasi (`PAID`):
     - `marketplace`: memperbarui `marketplace_orders` (`paid`, `paidAt`).
     - `events`: membuat/mengonfirmasi `event_registrations` & `event_transactions` (`paid`) secara server-side.
     - `cibarani_booking` / `cibarani_products`: memperbarui status booking/order Cibarani menjadi `confirmed` / `paid`.
     - `academy`: mencatat `academy_enrollments` (`active`) untuk akses kursus/materi berbayar.
     - `boomboom`: mencatat status pembayaran trip terverifikasi pada `boomboom_payments` & `boomboom_trips`.
     - `b2b_preorder`: mencatat `b2b_preorders` (`dp_paid` / `paid`).
   - **Tidak pernah** memanggil atau mengubah mekanisme reward/airdrop/staking BMC.
4. **`_reconciliation.js` (Admin Monitoring & Reconciliation — Baru):**
   - Menyediakan query terpaginasi, filter modul/status/kanal/tanggal, deteksi anomali (DOKU `SUCCESS` namun order masih `pending`, amount mismatch, missing webhook), dan audit log.

---

## 2. Rancangan Database Firestore (Non-Destruktif)

Prinsip: **Gunakan kembali seluruh koleksi payment yang sudah ada** (`marketplace_orders`, `payment_intents`, `payment_intent_ids`, `payment_intent_idempotency`, `provider_transactions`, `webhook_events`, `marketplace_audit_events`). Tidak ada koleksi lama yang dihapus atau di-truncate.

### A. Koleksi Existing yang Dipertahankan
- `marketplace_orders` — tetap digunakan oleh BambuNUSA Marketplace (`doku-order-create` & `midtrans-*`).
- `payment_intents`, `payment_intent_ids`, `payment_intent_idempotency`, `provider_transactions`, `webhook_events`, `marketplace_audit_events` — digunakan bersama oleh Marketplace maupun Payment Engine terpusat (ditambahkan field opsional `sourceModule`, `sourceRecordId`, `fulfillmentStatus`).

### B. Koleksi Baru untuk Multi-Modul Payment Engine
1. **`payment_products`** *(katalog harga server-side untuk modul non-marketplace)*:
   - `productId` (doc ID), `productCode`, `moduleCode` (`events` | `cibarani_booking` | `cibarani_products` | `academy` | `boomboom` | `b2b_preorder`), `sourceRecordId`, `name`, `priceIdr` (integer `> 0`), `currency` (`"IDR"`), `isActive` (boolean), `metadata`, `createdAt`, `updatedAt`.
   - **Write rule:** `allow read: if true; allow write: if isServerAdmin();`
2. **`payment_orders`** *(order terpusat untuk modul non-marketplace)*:
   - `orderId` (doc ID), `orderNumber` (`INV-...`), `userId`, `sourceModule`, `sourceRecordId`, `productId`, `quantity`, `subtotalIdr`, `discountIdr`, `taxIdr`, `totalIdr`, `currency` (`"IDR"`), `paymentStatus` (`CREATED` | `PENDING` | `PAID` | `FAILED` | `EXPIRED` | `CANCELLED` | `REFUND_PENDING` | `REFUNDED` | `PARTIALLY_REFUNDED`), `fulfillmentStatus` (`pending` | `fulfilled` | `failed`), `idempotencyKey`, `expiresAt`, `paidAt`, `recordVersion`, `createdAt`, `updatedAt`.
   - **Write rule:** `allow read: if isSignedIn() && (resource.data.userId == request.auth.uid || isServerAdmin()); allow write: if false;` (100% server-side Admin SDK).
3. **`payment_refunds`** *(pencatatan refund terpisah dari status pembayaran)*:
   - `refundId`, `intentId`, `orderId`, `refundReference`, `amountIdr`, `currency`, `reason`, `status` (`REFUND_PENDING` | `REFUNDED` | `REJECTED`), `providerReference`, `requestedBy`, `approvedBy`, `createdAt`, `updatedAt`.
   - **Write rule:** `allow read: if isServerAdmin(); allow write: if false;`
4. **`payment_audit_logs`** *(jejak audit operasional & koreksi admin)*:
   - `auditId`, `actorId`, `action`, `entityType`, `entityId`, `beforeData`, `afterData`, `occurredAt`.
   - **Write rule:** `allow read: if isServerAdmin(); allow write: if false;`

### C. State Machine Status Pembayaran
- `CREATED` -> `PENDING` -> `PAID` | `FAILED` | `EXPIRED` | `CANCELLED`
- `PAID` -> `REFUND_PENDING` -> `REFUNDED` | `PARTIALLY_REFUNDED`
- **Aturan Ketat:**
  1. `REFUNDED` / `PARTIALLY_REFUNDED` **tidak dapat** kembali ke `PAID`.
  2. `PAID` **tidak dapat** di-downgrade oleh notifikasi `PENDING`/`EXPIRED` yang datang terlambat.
  3. Redirect frontend **tidak pernah** mengubah `paymentStatus` menjadi `PAID`.
  4. Duplicate webhook **tidak pernah** mengeksekusi Fulfillment Adapter dua kali (`fulfillmentStatus == 'fulfilled'` bersifat idempoten).

---

## 3. Rancangan API Endpoints (`api/payment/[action].js`)

Semua endpoint baru berada di `api/payment/[action].js` (tetap `12` Serverless Functions):
- `POST /api/payment/engine-order-create` — Auth Firebase + per-UID rate limit (`createInMemoryRateLimiter` dari `api/_utils/aiProxy.js`), hitung harga dari DB server (`payment_products` / koleksi sumber terverifikasi), buat `payment_orders` (`CREATED`).
- `POST /api/payment/engine-checkout` — Auth Firebase + verifikasi kepemilikan order + `Idempotency-Key`, buat DOKU Checkout via `_doku-client.js`, simpan `payment_intents` & `provider_transactions`, kembalikan `redirectUrl` & `expiresAt`.
- `GET /api/payment/engine-status?orderId=...` — Auth Firebase + owner/admin check + live DOKU Status Inquiry fallback jika masih `PENDING`.
- `POST /api/payment/doku-notification` *(existing)* — Diperluas secara backward-compatible agar selain `marketplace_orders`, juga memproses `payment_orders` + memanggil `_fulfillment-adapters.js` tepat satu kali.
- `GET /api/payment/admin-payments` — Wajib `isServerAdmin`, mendukung filter `module`, `status`, `channel`, `q`, dan `dateFrom`/`dateTo`.
- `GET /api/payment/admin-reconciliation` — Wajib `isServerAdmin`, mendeteksi mismatch status, nominal, atau missing webhook.
- `POST /api/payment/admin-retry-fulfillment` — Wajib `isServerAdmin`, menjalankan ulang Fulfillment Adapter secara idempoten untuk order yang sudah `PAID` + mencatat `payment_audit_logs`.

---

## 4. Rancangan Keamanan `firestore.rules`

Perubahan keamanan pada `firestore.rules` (hanya diperketat pada celah yang teraudit, tanpa memutus fitur existing):
1. **`marketplace_products/{docId}`:**
   - `allow read: if true;`
   - `allow create: if isSignedIn() && !('merchantType' in request.resource.data && request.resource.data.merchantType == 'ysnj') && !('isYsnjProduct' in request.resource.data && request.resource.data.isYsnjProduct == true);` (kecuali `isServerAdmin()`).
   - `allow update: if isServerAdmin() || (isSignedIn() && (resource.data.ownerUid == request.auth.uid || resource.data.vendor == request.auth.uid) && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['merchantType', 'isYsnjProduct']));`
   - `allow delete: if isServerAdmin() || (isSignedIn() && (resource.data.ownerUid == request.auth.uid || resource.data.vendor == request.auth.uid));`
   *(Catatan: menjaga CRUD UMKM di `MarketplaceContext.jsx` tetap berjalan sambil mencegah user biasa memalsukan produk menjadi milik YSNJ atau mengubah harga produk toko lain.)*
2. **`boomboom_payments/{docId}` & `event_transactions/{docId}`:**
   - `allow read: if isSignedIn();`
   - `allow write: if isServerAdmin();` *(mencegah pemalsuan status pembayaran tiket/trip langsung dari client browser).*
3. **Koleksi Payment Engine Baru (`payment_products`, `payment_orders`, `payment_refunds`, `payment_audit_logs`, `academy_enrollments`):**
   - Write dari client diblokir (`allow write: if false;` atau `isServerAdmin()` untuk katalog `payment_products`).

---

## 5. Kebutuhan Migrasi & Dampak Terhadap Sistem Existing

| Aspek | Kebutuhan Migrasi | Dampak Terhadap Sistem Existing |
|---|---|---|
| **Data & Koleksi Existing** | **Zero destructive migration.** Tidak ada penghapusan/modifikasi massal pada `marketplace_orders`, `marketplace_products`, `users`, `reward_ledger`, `boomboom_trips`. | Marketplace & Midtrans berjalan 100% seperti semula tanpa downtime. |
| **Produk & Harga Modul Baru** | Saat modul baru (Events, Cibarani, Academy, BoomBoom, Pre-Order) diaktifkan di Phase 2, harga server-side disimpan/disinkronkan ke `payment_products` (atau dibaca langsung dari dokumen sumber yang terkunci oleh `isServerAdmin()`). | Modul gratis (`KoDiBa`, `Membership`, `Careers`, `Plantation`, `SupplyChain`, `Guano`) **tidak disentuh sama sekali**. |
| **BMC Token & KoDiBa** | Tidak ada migrasi atau perubahan kontrak/saldo/airdrop/staking. | 100% terisolasi dan aman. |
| **Vercel Serverless Budget** | Seluruh action baru masuk ke `api/payment/[action].js`. | Tetap **`12 / 12`** Vercel Serverless Functions. |
| **Environment Uji** | Semua pengujian Phase 1–3 dijalankan di **Firebase Staging (`bamboochain-staging`) + Vercel Preview + DOKU Sandbox**. | **Production (`bamboochain-official` / `www.bamboochain.id`) tidak berubah** sampai persetujuan final Anda. |

---

## 6. Urutan Implementasi Bertahap Setelah Desain Disetujui

1. **Phase 1A (Core Engine & Security):** Implementasi `_payment-engine.js`, `_fulfillment-adapters.js` (kerangka + adapter `marketplace`), per-UID rate limiting di `api/payment/[action].js`, hardening `firestore.rules`, dan unit test lengkap + regression test.
2. **Phase 2A (Events & Event Organizer):** Integrasi tiket/registrasi berbayar `EventsPage.jsx` + fulfillment `event_registrations` & `event_transactions` + regression test.
3. **Phase 2B (Cibarani Booking & Products):** Integrasi checkout DOKU pada `CibaraniBookingPage.jsx` & `CibaraniProductsPage.jsx` + regression test.
4. **Phase 2C (BaMbooChain Academy):** Integrasi pembelian kursus/materi berbayar + `academy_enrollments` + regression test.
5. **Phase 2D (BoomBoom & B2B Pre-Order):** Integrasi pembayaran layanan BoomBoom & B2B Pre-Order sesuai skema tarif + regression test.
6. **Phase 3 (Admin Dashboard & Reconciliation):** Endpoint `admin-payments`, `admin-reconciliation`, `admin-retry-fulfillment` + tab **Payment Management** di `AdminPortalPage.jsx` + uji Staging Sandbox.
