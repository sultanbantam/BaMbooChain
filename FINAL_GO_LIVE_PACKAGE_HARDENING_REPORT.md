# Final Go-Live Package Hardening Report — BaMbooChain Payment Engine

**Tanggal:** 2 Desember 2026  
**Status Go-Live Production:** **`NO-GO` (`BLOCKED` pada DOKU Production & Persetujuan Eksekusi)**  
*(Seluruh pengujian lokal lulus, namun Go-Live **belum** siap dieksekusi sebelum kanal DOKU Production berstatus `ACTIVE`, konfirmasi Notification URL/MCC/settlement diterima, dan Owner memberi persetujuan final.)*

---

## 1. Perbaikan yang Diselesaikan (HIGH, MEDIUM, LOW)

### A. HIGH — Hardening [`seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs)
1. **Target Project & Credential Isolation:**
   - Memvalidasi `draft.targetProject === 'bamboochain-official'`, `confirmedProject === 'bamboochain-official'`, `OWNER_SEED_APPROVED=true`, dan `app.options.projectId === 'bamboochain-official'`.
   - Menolak `GOOGLE_APPLICATION_CREDENTIALS` yang mengarah ke file staging (`STAGING_CREDENTIAL_REJECTED`) atau file kredensial dengan `project_id !== 'bamboochain-official'` (`CREDENTIAL_PROJECT_MISMATCH`), tanpa fallback diam-diam ke staging dan tanpa mencetak secret/private key.
2. **Pre-Write Ownership Validation:**
   - Sebelum ada penulisan ke `payment_products` atau `marketplace_products`, script membaca `marketplace_products/ETkLTAtROgItmo4YBSwI` dan langsung membatalkan proses jika dokumen tidak ada (`MISSING_MARKETPLACE_PRODUCT`) atau `vendor !== 'admin_yayasan'` (`OWNERSHIP_MISMATCH`).
3. **Post-Write Read-Back Verification:**
   - Setelah penulisan idempoten (`set(..., { merge: true })`), script membaca kembali seluruh `12` dokumen `payment_products` dan `ETkLTAtROgItmo4YBSwI`, memverifikasi `priceIdr`, `unit`, `minOrder`, `minOrderUnit`, `isActive`, `checkoutEnabled`, `merchantType`, dan `stock` (`POST_WRITE_VERIFICATION_FAILED` bila ada ketidaksesuaian).

### B. MEDIUM — Kriteria Smoke Test ([`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md))
- Menambahkan tabel kriteria **Test Case, Expected Result, PASS Criteria, FAIL Criteria, dan Rollback Trigger** yang memisahkan Fase 1 (**DOKU Sandbox**) dan Fase 2 (**Production**), mencakup negative guards, checkout creation, DOKU provider response, webhook signature, amount/currency verification, status `PAID`, fulfillment exactly once, Payment History, dan refund.

### C. LOW — Dokumentasi Rollback & Isolasi Kredensial ([`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md))
- Menjelaskan bahwa `DOKU_ENABLED_CHANNELS=""` memerlukan redeploy/runtime reload, **Promote to Production** adalah rollback kode tercepat, serta rollback kode Vercel tidak otomatis mengembalikan `firestore.rules` atau data katalog Firestore — dilengkapi urutan rollback terpisah per komponen.

---

## 2. Hasil Pengujian & Verifikasi (PASS / FAIL / BLOCKED)

### PASS
- **Seluruh Unit & Regression Tests (`55/55`):** `node --test tests/paymentEngine.test.mjs tests/dokuPayment.test.mjs tests/distributedRateLimiter.test.mjs tests/seedProductionCatalog.test.mjs tests/bamboonomic.test.mjs tests/aiProxy.test.mjs` — **55 passed, 0 failed, 0 skipped**.
  - Mencakup dry-run seed (`0` writes), project mismatch (`CONNECTED_PROJECT_MISMATCH`, `TARGET_PROJECT_MISMATCH`), staging credential rejection (`STAGING_CREDENTIAL_REJECTED`), missing marketplace product (`MISSING_MARKETPLACE_PRODUCT`), ownership mismatch (`OWNERSHIP_MISMATCH`), dan post-write verification failure (`POST_WRITE_VERIFICATION_FAILED`) menggunakan mock Firestore.
- **Seed Script Dry-Run (`node docs/payment-engine/seed-production-catalog.mjs`):** **PASS** (`12` `payment_products`, `1` update `ETkLTAtROgItmo4YBSwI`, zero writes).
- **Production Build (`npm run build`):** **PASS** (`vite build` selesai dalam `4.88s`).
- **Vercel Serverless Functions:** **PASS (`12/12`)** (memenuhi batas maksimal 12).
- **Credential Tracking (`git ls-files`):** **PASS** (`0` file credential/env ter-track).

### FAIL
- **Tidak ada kegagalan pada pengujian lokal (`0 failed`).**

### BLOCKED (Menahan Status Tetap `NO-GO`)
1. **Kanal DOKU Production Masih `UPDATING`:** `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA` Non-SNAP), `Regular Sale - DOKU` (`CREDIT_CARD`), dan `QRIS` belum `ACTIVE`.
2. **Konfirmasi Resmi DOKU Belum Lengkap:** Notification URL (`https://www.bamboochain.id/api/payment/doku-notification`), MCC resmi, dan settlement Production belum memiliki bukti konfirmasi final.
3. **Inspeksi Langsung `vercel env ls production` di Sandbox (`EPERM`):** Perlu verifikasi visual di Vercel Dashboard sebelum `vercel deploy --prod`.
4. **Eksekusi Production (Dilarang Tanpa Persetujuan Owner):** Belum ada penulisan/seed ke `bamboochain-official`, belum ada deploy `firestore.rules`, belum ada perubahan Vercel Production env vars, dan belum ada `vercel deploy --prod`.
