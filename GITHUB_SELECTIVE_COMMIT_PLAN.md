# GitHub Selective Commit Plan (`bamboonomic-phase2`)

**Aturan Wajib:** Jangan menjalankan `git add -A`. Stage hanya file terverifikasi di bawah ini setelah persetujuan Owner.

---

## 1. File yang MASUK Selective Commit (Berdasarkan Kategori)

### A. Backend API (`api/`)
- `api/bamboonomic/[action].js` *(Bamboonomic router — modified)*
- `api/payment/[action].js` *(Unified Payment Engine + Midtrans + DOKU router — modified)*
- `api/_utils/aiProxy.js` *(AI proxy helper — new)*
- `api/payment/_doku-client.js` *(Fail-closed DOKU client — new)*
- `api/payment/_doku-orchestration.js` *(DOKU orchestration & webhook — new)*
- `api/payment/_fulfillment-adapters.js` *(Idempotent fulfillment adapters — new)*
- `api/payment/_payment-engine.js` *(Central Payment Engine — new)*
- `api/payment/_rate-limiter.js` *(Distributed Firestore rate limiter — new)*

### B. Frontend (`src/`)
- `src/services/paymentEngineClient.js`
- `src/services/aiClient.js`
- `src/components/PaymentHistoryPanel.jsx`
- `src/components/community/EventRegistrationModal.jsx`
- `src/context/MarketplaceContext.jsx`
- `src/pages/bamboochain/{AcademyPage,BambooMeetingPage,MarketplacePage,PreOrderPage}.jsx`
- `src/pages/bambupedia/{BambooBotPage,Index,TaxonomyAnalysis}.jsx`
- `src/pages/boomboom/BoomBookPage.jsx`
- `src/pages/cibarani/{CibaraniBookingPage,CibaraniProductsPage}.jsx`
- `src/pages/community/EventsPage.jsx`
- `src/utils/{aiTrackRecordService,bursaAiService,wanipiroService}.js`

### C. Firestore Rules & Configuration
- `firestore.rules`
- `vercel.json`
- `.gitignore` *(secret hygiene: `*firebase-adminsdk*.json`, `*service-account*.json`, `*-credentials.json`, `.env.*`)*

### D. Tests (`tests/`)
- `tests/paymentEngine.test.mjs`
- `tests/dokuPayment.test.mjs`
- `tests/distributedRateLimiter.test.mjs`
- `tests/seedProductionCatalog.test.mjs`
- `tests/marketplaceLegacyCompat.test.mjs`
- `tests/bamboonomic.test.mjs`
- `tests/aiProxy.test.mjs`

### E. Documentation & Go-Live Package (`docs/payment-engine/` & Root Reports)
- `docs/payment-engine/BAMBOOCHAIN_PAYMENT_AUDIT.md`
- `docs/payment-engine/PHASE_1_ARCHITECTURE_AND_DB_DESIGN.md`
- `docs/payment-engine/backups/firestore.rules.pre-phase1a.bak`
- `docs/payment-engine/firestore.rules.production-ready`
- `docs/payment-engine/production-catalog-draft.json`
- `docs/payment-engine/seed-production-catalog.mjs`
- `docs/BAMBOONOMIC_*.md`
- `FINAL_PRE_GO_LIVE_AUDIT.md`, `DOKU_FAIL_CLOSED_HARDENING_REPORT.md`, `PRODUCTION_GO_LIVE_CHECKLIST.md`, `PRODUCTION_DEPLOYMENT_PACKAGE.md`, `PRODUCTION_ROLLBACK_PLAN.md`, `PRODUCTION_SMOKE_TEST_PLAN.md`, `PRODUCTION_GO_LIVE_PACKAGE_REVIEW.md`, `FINAL_GO_LIVE_PACKAGE_HARDENING_REPORT.md`, `FINAL_INTEGRATED_DEPLOYMENT_READINESS.md`, `INTEGRATION_STABILIZATION_REPORT.md`, `GITHUB_SELECTIVE_COMMIT_PLAN.md`, `VERCEL_PREVIEW_FINAL_CHECKLIST.md`

---

## 2. File yang DIKECUALIKAN (Jangan Di-Commit)

- **Credential & Env Secrets:** `*firebase-adminsdk*.json` (`bamboochain-staging-firebase-adminsdk-fbsvc-c28d183e31.json`), `.env*` *(sudah diabaikan `.gitignore`, 0 ter-track di Git)*.
- **Temporary / Misc / Eksperimen Lokal:** `1/`, `ciwee.md`, `update1.md`, `check_assets.ps1`, `generate_play_assets.ps1`, `android/bmc01.jpeg`.
- **Standalone Harness / Service v2 Eksperimental (Opsional / Pisahkan dari Commit Utama):** `services/marketplace-service/` dan `tools/marketplace-contract-harness/` *(dipisahkan agar tidak mencampur kontrak v2 yang belum aktif dengan rilis Preview/Phase 1B saat ini)*.
