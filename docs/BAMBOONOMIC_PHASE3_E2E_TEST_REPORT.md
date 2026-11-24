# BAMBOONOMIC — PHASE 3 STAGING E2E TEST REPORT

**Branch:** `bamboonomic-phase2`  
**Vercel Preview URL:** `https://website-yayasan-cd09kfu6k-sultanbantams-projects.vercel.app` (`dpl_8DKqzXsP9q5pTiEC2csZDGb796HV`)  
**Staging Firebase Project:** `bamboochain-staging` (`939000701036`)  
**Production Safety:** `bamboochain-official` untouched, zero Production deploys, Stage 2 disabled (`503 ONCHAIN_PAYOUT_DISABLED`)

---

## 1. Live Vercel Preview + `bamboochain-staging` E2E Test Results
Executed using dedicated staging test accounts (`p3_u1_*@test.bamboochain.id`, `p3_u2_*@test.bamboochain.id`) created and cleaned up on `bamboochain-staging`, calling live Preview API endpoints via `npx vercel curl`:

| # | Test Scenario | Observed Result |
|---|---|---|
| 1 | `GET /api/bamboonomic/runtime-health` | **PASS** (`200`, `vercelEnv: preview`, `firebaseProjectId: bamboochain-staging`, `serviceAccountProjectId: bamboochain-staging`, `adminAuthConnected: true`, `adminFirestoreConnected: true`) |
| 2 | Firebase Auth Signup & ID Tokens (`bamboochain-staging`) | **PASS** (2 staging accounts created, valid ID tokens issued) |
| 3 | Live Firestore Security Rules (`bamboochain-staging`) | **PASS** (`PERMISSION_DENIED` on `bmcBalance > 0`, `isAdmin: true`, `kycStatus: 'verified'`, and `reward_ledger`; owner `bioText` update allowed) |
| 4 | All 17 Bamboonomic Categories (`POST /api/bamboonomic/events`) | **PASS** (`ACT01`, `ACT02`, `ACT03`, `ACT08`, `ACT12`, `ACT13` -> `201 VERIFIED`; `ACT04`–`ACT07`, `ACT09`–`ACT11`, `ACT14`–`ACT17` -> `201 PENDING_REVIEW`) |
| 5 | Anti-Fraud (`one_time_only` `ACT01`, self-engagement `ACT12`) | **PASS** (`409` rejected) |
| 6 | Server-Side Internal Wallet (`checkin`, `mission`, `event-reward`, `spend`, `stake`/KoDiBa, `gift`, overdraw) | **PASS** (`200` on valid ops, `409` on duplicate checkin & overdraw, zero negative balance) |
| 7 | Concurrent Claims (`Promise.all` 2x 60% claimable) | **PASS** (`1x 201`, `1x 409`, zero negative balance) |
| 8 | Unauthorized Admin RBAC (`admin-overview`, `admin-approve`) | **PASS** (`403` rejected for ordinary staging user) |
| 9 | Ledger & Reconciliation Consistency (`GET /api/bamboonomic/reconciliation`) | **PASS** (`200`, `bamboonomic_claimable_micro >= 0`) |

---

## 2. Automated Unit, Regression & Emulator Suites
- **Unit, Bamboonomic & Midtrans Regression Suite (`node --test tests/bamboonomic.test.mjs tools/marketplace-contract-harness/test/midtrans-orchestration.test.js tools/marketplace-contract-harness/test/midtrans-webhook-repository.test.js`):** **33/33 passed (`1133.64ms`, 0 failed)**.
- **Firebase Auth & Firestore Emulator (`demo-bamboonomic-staging`):** **1/1 passed (`12.58s` test / `14.79s` runner, 0 failed)** — covers full admin approval, validation approval, event verification, and `FirestoreBamboonomicStore` transactions.
- **Vite Production Build (`npm run build`):** **Passed (`11.54s`)**.

---

## 3. Midtrans Notification `503` Investigation
- **Observed:** `POST /api/payment/midtrans-notification` returns `503 {"error":"PAYMENT_NOTIFICATION_UNAVAILABLE"}`.
- **Root Cause (`api/payment/_midtrans-notification.js`):** The default handler intentionally fails closed with `503` because `createMidtransSandboxNotificationHandler({ serverKey, statusInquiry, webhookRepository })` requires a wired sandbox `statusInquiry` client and durable `webhookRepository` so unverified webhook requests cannot transition order/payment state. No real payment transactions were executed.
