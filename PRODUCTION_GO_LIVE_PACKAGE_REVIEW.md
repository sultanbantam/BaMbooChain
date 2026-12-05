# Independent Review — BaMbooChain Production Go-Live Package

**Tanggal Review:** 2 Desember 2026  
**Objek Review:**
- [`PRODUCTION_DEPLOYMENT_PACKAGE.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_DEPLOYMENT_PACKAGE.md)
- [`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md)
- [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md)
- [`docs/payment-engine/firestore.rules.production-ready`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/firestore.rules.production-ready)
- [`docs/payment-engine/seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs)
- [`docs/payment-engine/production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json)

---

## 1. Ringkasan Hasil Review per Domain

| Domain | Status | Catatan Utama |
|---|---|---|
| **1. Seed Script & Katalog Draft** | **PASS (Hardened)** | Idempotent (`merge: true`), target `bamboochain-official` tervalidasi, isolasi kredensial staging (`STAGING_CREDENTIAL_REJECTED`), pre-write ownership check (`vendor === 'admin_yayasan'`), dan post-write read-back verification teruji di [`tests/seedProductionCatalog.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/seedProductionCatalog.test.mjs). |
| **2. Firestore Rules** | **PASS** | `payment_orders`, `payment_refunds`, `payment_audit_logs`, `payment_rate_limits`, `payment_intents`, `provider_transactions`, `webhook_events`, `academy_enrollments`, `cibarani_payment_fulfillments`, dan `b2b_preorders` terkunci (`allow write: if false;` dari client). CRUD UMKM non-YSNJ tetap berjalan; modul lain tetap utuh. |
| **3. Deployment & Keamanan** | **PASS dengan Catatan (`CRITICAL` eksternal, `MEDIUM` operasional)** | Tepat **12** Vercel Serverless Functions, prosedur rollback terpisah per komponen tersedia, tidak ada secret ter-track di Git, dan `_doku-client.js` sudah fail-closed. Tetap **`NO-GO`** karena kanal DOKU Production masih `UPDATING` & env var Production belum terinspeksi langsung dari CLI sandbox. |
| **4. Smoke Test Plan** | **PASS (Hardened)** | Matriks kriteria **PASS/FAIL** dan **Rollback Trigger** lengkap tersedia untuk Sandbox & Production di [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md). |

---

## 2. Daftar Temuan Berdasarkan Tingkat Keparahan

### CRITICAL
1. **Blocker Eksternal DOKU Production (Go-Live Gatekeeper):**
   - `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA` Non-SNAP), `Regular Sale - DOKU` (`CREDIT_CARD`), dan `QRIS` di DOKU Back Office masih berstatus `UPDATING`, dan konfirmasi resmi Notification URL, MCC, serta settlement belum tersedia.
   - **Dampak:** Eksekusi Production Go-Live tetap **`NO-GO`** sampai kanal target berstatus `ACTIVE` dan bukti konfirmasi lengkap.

### HIGH
1. **Tidak Ada Pre-Write Ownership Check & Post-Seed Verification pada [`seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs):**
   - Script langsung memanggil `db.collection('marketplace_products').doc('ETkLTAtROgItmo4YBSwI').set(..., { merge: true })` tanpa memverifikasi terlebih dahulu bahwa dokumen sudah ada dan `vendor === 'admin_yayasan'`.
   - Script tidak melakukan **read-back verification** setelah seed untuk memastikan seluruh `12` dokumen `payment_products` dan `ETkLTAtROgItmo4YBSwI` di `bamboochain-official` benar-benar memiliki `priceIdr`, `stock`, `minOrder`, `isActive`, `checkoutEnabled`, dan `merchantType: 'ysnj'` sesuai [`production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json).
   - `draft.targetProject === 'bamboochain-official'` juga belum divalidasi di awal script.

### MEDIUM
1. **Kriteria PASS/FAIL Eksplisit Belum Tersedia di [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md):**
   - Langkah pengujian sudah lengkap, tetapi belum ada matriks PASS/FAIL terstruktur (mis. status HTTP wajib, jumlah dokumen `academy_enrollments` / `cibarani_payment_fulfillments` tepat `1`, dan kondisi kapan wajib melakukan rollback segera).
2. **Inspeksi Langsung `vercel env ls production` Terhalang Sandbox (`EPERM`):**
   - Sebelum `vercel deploy --prod`, operator wajib memverifikasi langsung di Vercel Dashboard bahwa `DOKU_ENV=production` dan `DOKU_ENABLED_CHANNELS` hanya berisi kanal yang sudah `ACTIVE` (tanpa `QRIS` dan tanpa kanal `UPDATING`).

### LOW
1. **Klarifikasi Waktu Efektif Kill-Switch di [`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md):**
   - Mengubah `DOKU_ENABLED_CHANNELS=""` di Vercel Project Settings memerlukan redeploy agar berlaku pada fungsi serverless; perlu ditegaskan bahwa rollback deployment via **Promote to Production** di Vercel Dashboard adalah opsi tercepat bila redeploy env memakan waktu.
2. **Isolasi Kredensial Saat Menjalankan Seed:**
   - Pastikan `GOOGLE_APPLICATION_CREDENTIALS` saat seed Production nanti tidak mengarah ke file staging `bamboochain-staging-firebase-adminsdk-fbsvc-c28d183e31.json` di root workspace.

---

## 3. Rekomendasi Perbaikan (Sebelum Persetujuan Eksekusi)

1. **Perkuat [`seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs):**
   - Tambahkan validasi `draft.targetProject === 'bamboochain-official'`.
   - Sebelum menulis `marketplace_products/ETkLTAtROgItmo4YBSwI`, baca dokumen terlebih dahulu dan batalkan jika `!snap.exists` atau `snap.data().vendor !== 'admin_yayasan'`.
   - Tambahkan fase **Post-Seed Verification** yang membaca ulang seluruh `12` dokumen `payment_products` dan `ETkLTAtROgItmo4YBSwI` lalu memverifikasi kecocokan `priceIdr`, `stock`, `minOrder`, `isActive`, dan `checkoutEnabled`.
2. **Tambahkan Tabel Kriteria PASS/FAIL ke [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md):**
   - Cantumkan kondisi `PASS`, `FAIL`, dan trigger rollback otomatis untuk setiap tahap uji (Sandbox & Production).
3. **Tambahkan Catatan Redeploy pada Kill-Switch di [`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md).**
4. **Pertahankan Status `NO-GO`** sampai DOKU Production `ACTIVE`, konfirmasi Notification URL/MCC/settlement diterima, dan Owner memberi persetujuan final.
