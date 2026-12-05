# BaMbooChain Payment Engine — Production Go-Live Package

**Tanggal Paket:** 2 Desember 2026  
**Target Production:** `https://www.bamboochain.id` & Firebase `bamboochain-official`  
**Status Saat Ini:** **PAKET SIAP REVIEW — BELUM DIEKSEKUSI (`NO-GO` hingga kanal DOKU Production `ACTIVE`, konfirmasi DOKU lengkap, dan persetujuan final Owner)**

---

## 1. Ringkasan Kesiapan

- **Unit & Regression Tests:** **55/55 PASS** (`tests/paymentEngine.test.mjs`, `tests/dokuPayment.test.mjs`, `tests/distributedRateLimiter.test.mjs`, `tests/seedProductionCatalog.test.mjs`, `tests/bamboonomic.test.mjs`, `tests/aiProxy.test.mjs`).
- **Vite Production Build:** **PASS** (`npm run build` selesai dalam `4.88s`).
- **DOKU Fail-Closed Hardening:** **PASS** (`DEFAULT_DOKU_ENABLED_CHANNELS = []`, hanya kanal eksplisit dalam `DOKU_ENABLED_CHANNELS` yang lolos allowlist Non-SNAP yang aktif; `QRIS` dan `SNAP` diblokir; `503 DOKU_NO_CHANNELS_ENABLED` bila kosong).
- **Vercel Serverless Functions:** **12/12** (memenuhi batas maksimal 12).
- **Katalog & Rules Siap Review:**
  - Rules siap review: [`docs/payment-engine/firestore.rules.production-ready`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/firestore.rules.production-ready) (identik dengan [`firestore.rules`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/firestore.rules), `193` baris / `13.801` bytes).
  - Draft katalog: [`docs/payment-engine/production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json) (`12` `payment_products`, `1` update `marketplace_products` YSNJ).
  - Script seed dry-run teruji: [`docs/payment-engine/seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs).

---

## 2. Daftar File yang Siap Dideploy

### A. Backend & Payment Engine (`api/` — 12 Serverless Functions Aktif)
- **Active Functions (12):**
  1. `api/payment/[action].js` *(Central Payment Engine + Midtrans & DOKU Marketplace routes)*
  2. `api/bamboonomic/[action].js`
  3. `api/game/reward.js`
  4. `api/oauth/authorize.js`
  5. `api/oauth/register.js`
  6. `api/oauth/token.js`
  7. `api/oauth/userinfo.js`
  8. `api/pi/[action].js`
  9. `api/share.js`
  10. `api/shipping/rates.js`
  11. `api/sso/mint-token.js`
  12. `api/wallet/[action].js`
- **Payment Engine Internal Modules (`api/payment/_*.js`):**
  - [`api/payment/_doku-client.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_doku-client.js)
  - [`api/payment/_doku-orchestration.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_doku-orchestration.js)
  - [`api/payment/_payment-engine.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_payment-engine.js)
  - [`api/payment/_fulfillment-adapters.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_fulfillment-adapters.js)
  - [`api/payment/_rate-limiter.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_rate-limiter.js)
  - `api/_utils/aiProxy.js`

### B. Frontend & Konfigurasi
- [`src/services/paymentEngineClient.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/src/services/paymentEngineClient.js) & [`src/components/PaymentHistoryPanel.jsx`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/src/components/PaymentHistoryPanel.jsx)
- Modul terintegrasi: `MarketplacePage.jsx`, `MarketplaceContext.jsx`, `EventsPage.jsx`, `EventRegistrationModal.jsx`, `CibaraniBookingPage.jsx`, `CibaraniProductsPage.jsx`, `AcademyPage.jsx`, `PreOrderPage.jsx`, `BoomBookPage.jsx`
- [`vercel.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/vercel.json), [`.gitignore`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/.gitignore), [`firestore.rules`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/firestore.rules)

### C. Artefak Review, Audit, Seed, Rollback, & Smoke Test
- [`docs/payment-engine/firestore.rules.production-ready`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/firestore.rules.production-ready)
- [`docs/payment-engine/production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json)
- [`docs/payment-engine/seed-production-catalog.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/seed-production-catalog.mjs)
- [`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md)
- [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md)
- [`FINAL_PRE_GO_LIVE_AUDIT.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/FINAL_PRE_GO_LIVE_AUDIT.md), [`DOKU_FAIL_CLOSED_HARDENING_REPORT.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/DOKU_FAIL_CLOSED_HARDENING_REPORT.md), [`PRODUCTION_GO_LIVE_CHECKLIST.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_GO_LIVE_CHECKLIST.md)

---

## 3. Vercel Production Deployment Checklist (Urutan Eksekusi Setelah Persetujuan Owner)

### Prasyarat Wajib (Gatekeeper — Belum Terpenuhi)
- [ ] Kanal DOKU Production (`Virtual Account BCA - Close Amount` Non-SNAP / `Regular Sale - DOKU`) berstatus **`ACTIVE`** di DOKU Back Office.
- [ ] Konfirmasi tertulis DOKU untuk Notification URL `https://www.bamboochain.id/api/payment/doku-notification`, MCC resmi, dan settlement.
- [ ] **Persetujuan Final Owner** untuk eksekusi Production.

### Langkah Eksekusi (Hanya Setelah Prasyarat Terpenuhi)
1. **Backup State Production Sebelum Perubahan:**
   - Simpan snapshot `firestore.rules` Production `bamboochain-official` saat ini dan catat ID deployment Vercel Production aktif saat ini (lihat [`PRODUCTION_ROLLBACK_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_ROLLBACK_PLAN.md)).
2. **Verifikasi Environment Variables Vercel Production (tanpa mencetak secret):**
   - Pastikan `DOKU_ENV=production`, `DOKU_CLIENT_ID`, dan `DOKU_SECRET_KEY` terpasang (`Encrypted`).
   - Pastikan `DOKU_ENABLED_CHANNELS` **hanya** berisi channel Non-SNAP yang benar-benar berstatus **`ACTIVE`** di DOKU Back Office (contoh: `VIRTUAL_ACCOUNT_BCA` / `CREDIT_CARD` hanya jika sudah `ACTIVE`).
   - Pastikan `QRIS` **tidak** dimasukkan dan `DOKU_QRIS_APPROVED` tidak diset `true`.
3. **Deploy Firestore Rules Production (`bamboochain-official`):**
   - Review [`docs/payment-engine/firestore.rules.production-ready`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/firestore.rules.production-ready), lalu deploy ke `bamboochain-official`.
4. **Seed Katalog Production (`bamboochain-official`):**
   - Jalankan dry-run terlebih dahulu (`node docs/payment-engine/seed-production-catalog.mjs`), lalu jalankan eksekusi dengan `--execute --confirm-project=bamboochain-official` dan `OWNER_SEED_APPROVED=true`.
   - Verifikasi `PO-PBL-03` tetap `isActive: false` & `checkoutEnabled: false`, serta **40** produk non-YSNJ tidak berubah.
5. **Deploy Vercel Production:**
   - Jalankan `vercel deploy --prod` setelah seluruh langkah di atas selesai.
6. **Jalankan Post-Deployment Smoke Test:**
   - Ikuti [`PRODUCTION_SMOKE_TEST_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/PRODUCTION_SMOKE_TEST_PLAN.md). Sebelum persetujuan Production, seluruh transaksi uji wajib tetap di **DOKU Sandbox**.
