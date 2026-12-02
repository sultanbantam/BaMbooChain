# BaMbooChain Payment Engine — Phase 0 Project Discovery & Audit

**Date:** 2026-12-02  
**Project:** BaMbooChain (`bamboochain-official` / `bamboochain-staging`)  
**Organization:** Yayasan Sabumi Nusantara Jaya (YSNJ)  
**Scope:** Phase 0 Discovery & Audit (No Phase 1+ implementation started)

---

## 1. Existing Architecture

| Layer | Actual Implementation Discovered |
|---|---|
| **Frontend** | React `^19.2.4` + Vite `^8.0.1` (`vite.config`), React Router `^7.13.2`, Zustand `^5.0.13`, TanStack Query `^5.100.13`, Capacitor `^8.5.3` (Android) |
| **Backend / API** | Vercel Node.js Serverless Functions (`api/`), dynamic action routers (`api/payment/[action].js`, `api/bamboonomic/[action].js`, `api/wallet/[action].js`, `api/pi/[action].js`) — **12** serverless functions total (Vercel Hobby limit: `12`) |
| **Database & Rules** | Google Cloud Firestore (`firebase` `^12.13.0` client SDK, `firebase-admin` `^11.11.1` server SDK), governed by `firestore.rules` |
| **Authentication & RBAC** | Firebase Auth ID Tokens (`admin.auth().verifyIdToken()`), custom claims (`admin == true`, `role == 'admin_yayasan'`), plus JWT (`jsonwebtoken` `^9.0.3`, `JWT_SECRET`) for OAuth/SSO |
| **Hosting & Routing** | Vercel (`vercel.json` with `framework: "vite"`, `outputDirectory: "dist"`, rewrites for `/api/ai/:action`, `/api/approve`, `/api/complete`, `/article/*`, `/event/*`) |
| **Logging & Errors** | `console.error` / `console.warn` to Vercel Serverless runtime logs, structured JSON error responses (`{ success: false, error, code }`), `ai_usage_logs` & `marketplace_audit_events` in Firestore |
| **Admin Dashboard** | `src/pages/AdminPortalPage.jsx` (partners, locations, donations, events, volunteers), `src/pages/boomboom/BoomAdminDashboardPage.jsx`, `src/pages/cibarani/CibaraniAdminPage.jsx`, `src/pages/bamboochain/BamboonomicDashboardPage.jsx` — **no centralized Payment Management tab exists yet** |

---

## 2. Existing DOKU Integration Map

DOKU Checkout API (`POST /checkout/v1/payment` and `GET /orders/v1/status/{invoice_number}`) is already implemented cleanly on the backend without competing DOKU adapters:

- **`api/payment/[action].js`**:
  - Dispatches `doku-order-create`, `doku-charge`, `doku-status`, `doku-notification` (alongside legacy `midtrans-charge`, `midtrans-notification`, `midtrans-orchestration`).
  - Exports `config = { api: { bodyParser: false } }` and `readRequestBodyBuffer` (single-read `Buffer` stream parser with `1 MB` cap, `413` / `400` / `415` guards) so raw HTTP bytes are preserved for DOKU `Digest` verification.
- **`api/payment/_doku-client.js`**:
  - `createDokuClient()` (supports `DOKU_ENV=sandbox` -> `https://api-sandbox.doku.com` and `DOKU_ENV=production` -> `https://api.doku.com`; fails closed on missing credentials or invalid `DOKU_ENV`).
  - `createDokuSandboxClient()` (strict sandbox-only wrapper).
  - `buildDokuSignature()`, `computeDokuDigest(rawBuffer)`, `verifyDokuWebhookSignature()`, `isValidDokuCheckoutUrl()`.
  - Default `payment.payment_method_types`: `['CREDIT_CARD', 'VIRTUAL_ACCOUNT_BCA']` (configurable via `DOKU_ENABLED_CHANNELS`, excluding `QRIS` until verified).
- **`api/payment/_doku-orchestration.js`**:
  - `createDokuOrder`: server-side product lookup (`marketplace_products`), YSNJ ownership enforcement (`isYsnjOwnedProduct`), server-side shipping rate calculation (`SHIPPING_RATES_IDR`), stock check, atomic Firestore write.
  - `createDokuCharge`: idempotent charge creation via `payment_intent_idempotency`, creates `payment_intents` & `provider_transactions`, calls DOKU `/checkout/v1/payment`, returns `redirectUrl`.
  - `processDokuNotification`: verifies DOKU HMAC-SHA256 signature on raw `Buffer`, runs independent `getOrderStatus` inquiry, validates invoice, `IDR` currency, and amount, deduplicates via `webhook_events`, atomically transitions `marketplace_orders`, `payment_intents`, `provider_transactions`, and logs `marketplace_audit_events`.
  - `getDokuOrderStatus`: authenticated owner check + live DOKU status inquiry fallback sync if still `pending`.
- **Frontend**: `src/pages/bamboochain/MarketplacePage.jsx` integrates `doku-order-create`, `doku-charge`, and `doku-status` return polling.

---

## 3. Existing Database Schema Relevant to Payments

All collections live in Cloud Firestore (`firestore.rules`):

| Collection | Purpose | Write Access (`firestore.rules`) |
|---|---|---|
| `marketplace_products` | Product catalog (`priceIdr`, `stock`, `vendor`, `shopId`, `merchantType`) | Client `create, update: if isSignedIn()` (**risk — see Section 9**) |
| `marketplace_orders` | Order records (`orderId`, `buyerUid`, `items`, `totalIdr`, `provider`, `paymentState`, `status`, `invoiceNumber`, `paidAt`, `recordVersion`) | Client `create` blocked for `provider == 'doku'`; `update: if isServerAdmin()` |
| `payment_intents` | Payment intent state (`intentId`, `orderId`, `amountMinor`, `currency`, `provider`, `providerOrderId`, `state`, `requestHash`, `redirectUrl`) | `allow read: if isServerAdmin(); allow write: if false;` (Server Admin SDK only) |
| `payment_intent_ids` | Invoice-to-intent lookup index | Server Admin SDK only |
| `payment_intent_idempotency` | Idempotency key lock for `doku-charge` & Midtrans | Server Admin SDK only |
| `provider_transactions` | Gateway transaction state (`providerOrderId`, `providerState`, `providerTransactionId`, `amountMinor`) | Server Admin SDK only |
| `webhook_events` | Immutable webhook deduplication log (`webhookEventId`, `signatureVerified`, `statusInquiryVerified`, `processingState`) | Server Admin SDK only |
| `marketplace_audit_events` | Audit trail (`order.created`, `payment_intent.created`, `payment.notification.processed`, `payment.status_inquiry.synced`) | Server Admin SDK only |
| `boomboom_payments`, `event_transactions`, `reward_ledger`, `reward_claims`, `reward_payouts` | Module-specific / legacy / Bamboonomic records | Mixed (`boomboom_payments` & `event_transactions` currently allow signed-in client writes) |

---

## 4. Existing API Endpoints

Total Vercel Serverless Functions: **12 / 12** (Hobby plan maximum).

- **Payment Router (`api/payment/[action].js`):**
  - `POST /api/payment/doku-order-create`
  - `POST /api/payment/doku-charge`
  - `GET /api/payment/doku-status`
  - `POST /api/payment/doku-notification` (public, HMAC-SHA256 verified)
  - `POST /api/payment/midtrans-charge`
  - `POST /api/payment/midtrans-notification`
  - `POST /api/payment/midtrans-orchestration`
- **Other Routers / Functions (11 remaining functions):**
  - `api/bamboonomic/[action].js` (AI proxy + Bamboonomic reward/ledger/spend/stake/gift/mission/admin actions)
  - `api/wallet/[action].js` (`balance`, `pay`)
  - `api/shipping/rates.js`, `api/game/reward.js`, `api/pi/[action].js`, `api/share.js`, `api/sso/mint-token.js`, `api/oauth/{authorize,register,token,userinfo}.js`.

---

## 5. Existing Webhook Implementation

- Endpoint: `POST /api/payment/doku-notification` (publicly reachable, `Cache-Control: no-store`).
- **Signature Verification:** Uses `bodyParser: false` + single-read `Buffer` (`readRequestBodyBuffer`), computes `Digest = base64(sha256(rawBuffer))`, verifies `Client-Id` + `HMACSHA256` signature via `timingSafeEqual`.
- **Verification & Idempotency:** Rejects invalid signature (`401`), empty body (`400`), non-JSON `Content-Type` (`415`), invoice mismatch (`404`), amount/currency mismatch (`409`); performs independent `GET /orders/v1/status/{invoice}` inquiry; deduplicates via `webhook_events` inside `db.runTransaction`.
- **Legacy Midtrans Webhook:** Preserved separately in `api/payment/_midtrans-notification.js`.

---

## 6. Existing Merchant Configuration Status (No Secrets Exposed)

- **Vercel Preview (Sandbox):** `DOKU_ENV`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY` configured; Firebase project is `bamboochain-staging`.
  - **Cards (`CREDIT_CARD`):** Verified E2E on Preview (webhook `HTTP 200`, `webhook_events` recorded, Firestore `paid`).
  - **Virtual Account (`VIRTUAL_ACCOUNT_BCA` Non-SNAP `FIX_BILL`):** Verified E2E on Preview via `gtw-config-v2/simulator` (webhook `HTTP 200`, `webhook_events` recorded, Firestore `paid`).
  - **QRIS:** **Blocked** on DOKU Sandbox (`Settings > QRIS` Edit Notify URL returns `404 Not Found` and does not save; QRIS option does not appear on Checkout Link v2 for Brand `BRN-0227-1796066007925`).
- **Vercel Production:** `DOKU_ENV`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, and `DOKU_ENABLED_CHANNELS` are **not yet configured** in Vercel Production.
- **MCC:** Exact MCC code/description is not stored in the repository and must be confirmed by the administrator from official DOKU merchant records.
- **Firebase Production (`bamboochain-official`):** `marketplace_products` contains **40 documents** (`28` under `founder` / `PERPUBI`, `8` `hasanudin.agus04`, `2` `oji`, `1` `appadjomin`, `1` unattributed `Sedotan`); **none** currently have `merchantType: "ysnj"` or numeric `stock` set.

---

## 7. Existing Payment-Enabled Modules Classification

| Module | Files | Classification | Notes |
|---|---|---|---|
| **BambuNUSA Marketplace** | `src/pages/bamboochain/MarketplacePage.jsx`, `api/payment/[action].js` | **Existing payment** | DOKU Checkout (Cards + VA BCA for YSNJ products), Midtrans (bank transfer), and Web3 BMC escrow |
| **BoomBoom (Transport/Ride)** | `src/pages/boomboom/BoomBookPage.jsx`, `boomboom_payments` | **Partial payment** | Has `createPaymentSandboxSession` / `settlePaymentSandboxInFirestore` client-side sandbox simulation; no DOKU backend integration |
| **Event Organizer & Events** | `src/pages/EventOrganizerPage.jsx`, `src/pages/community/EventsPage.jsx` | **Partial payment** | Supports `ticketPrice` (IDR) and `ticketBmc` fields on events and `event_transactions` collection, but lacks server-side DOKU checkout & verified fulfillment |
| **Cibarani Booking & Products** | `src/pages/cibarani/CibaraniBookingPage.jsx`, `CibaraniProductsPage.jsx` | **Partial payment** | Has `indicativePrice` & `paymentMethod` selector (`TRANSFER_MANUAL`, `QRIS_DIRECT`, `BMC_ESCROW`, `USDT`) in client store; no server DOKU checkout |
| **B2B Pre-Order** | `src/pages/bamboochain/PreOrderPage.jsx` | **Planned payment** | Collects quantity & shows IDR total; mentions future smart contract escrow, no payment gateway call |
| **BaMbooChain Academy** | `src/pages/AcademyPage.jsx`, `src/pages/bamboochain/AcademyPage.jsx` | **Planned payment** | Has `academy_courses` and `premium_materials` gated by membership tier (`MembershipPage`); no IDR checkout flow yet |
| **KoDiBa** | `src/pages/kodiba/KoDiBaPage.jsx`, `api/bamboonomic/[action].js` | **Free module** *(token staking/airdrop only)* | Uses BMC staking (`balance-stake`) and 10 BMC airdrop; no IDR payment or membership fee implemented |
| **Membership** | `src/pages/MembershipPage.jsx` | **Free module** *(token-gated)* | Tiers (`1,000+`, `10,000+`, `100,000+` BMC) derived from Web3 `bmcBalance`, no fiat payment |
| **Careers** | `src/pages/CareersPage.jsx` | **Free module** | Job posts, demand posts, Web3 bounties; no paid recruitment fee implemented |
| **Plantation, SupplyChain, Guano** | `PlantationPage.jsx`, `SupplyChainPage.jsx`, `CibaraniGuanoPage.jsx` | **Free module** *(operational/internal)* | Internal tracking, bursa price display, guano operational ledger; no DOKU checkout |

---

## 8. Existing BMC Integration Dependencies

- **Internal BMC & Rewards (`api/bamboonomic/[action].js`, `api/bamboonomic/_engine.js`):** Server-side ledger (`reward_ledger`, `reward_claims`, `reward_payouts`) for 17 activity types, `balance-spend`, `balance-stake` (KoDiBa), `balance-gift`, `balance-mission`, `balance-event-reward`, `balance-referral-claim`, `balance-validation-approve`, and `balance-checkin`. On-chain payout is disabled (`503 ONCHAIN_PAYOUT_DISABLED`).
- **Legacy Custodial Wallet (`api/wallet/[action].js`):** `balance` and `pay` endpoints.
- **Separation:** `api/payment/*` (DOKU & Midtrans) is **completely decoupled** from BMC token supply, airdrops, and on-chain contracts. No payment currently mints or credits BMC automatically.

---

## 9. Identified Security Risks

1. **Client-Writable `marketplace_products` in `firestore.rules` (Line 104):** `allow create, update: if isSignedIn();` allows any authenticated user to mutate `priceIdr`, `stock`, or `merchantType: 'ysnj'` on existing products unless restricted to `isServerAdmin()` or product owner!
2. **Client-Writable Legacy Payment Collections (`firestore.rules` Lines 77, 102):** `boomboom_payments` and `event_transactions` currently allow `create` (and `update` on `boomboom_payments`) by any signed-in user.
3. **No Rate Limiting on `api/payment/[action].js`:** Unlike `api/_utils/aiProxy.js` (which has per-UID rate limiting), `doku-order-create` and `doku-charge` lack per-UID rate limiting.
4. **Production Readiness Gaps:** `DOKU_ENV`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY` are missing in Vercel Production; `bamboochain-official` has 0 products tagged `merchantType: "ysnj"` with numeric `stock`.
5. **QRIS Channel Blocked:** `404` on DOKU Back Office QRIS Notify URL configuration and absent from Checkout Link v2.

---

## 10. Existing Implementation That Can Be Reused

- `api/payment/_doku-client.js` (raw-body SHA-256 Digest, HMAC-SHA256 signing, `createDokuClient`, `getOrderStatus`, channel allowlist).
- `api/payment/_doku-orchestration.js` (server-side pricing, idempotent charge, webhook deduplication, independent inquiry, audit logging).
- `api/payment/[action].js` (`bodyParser: false` + `readRequestBodyBuffer` + Midtrans preservation).
- `firestore.rules` server-only locks on `payment_intents`, `payment_intent_ids`, `payment_intent_idempotency`, `provider_transactions`, `webhook_events`, `marketplace_audit_events`.

---

## 11. Missing Capabilities (vs Target Architecture)

1. **Multi-Module Payment Orchestrator & Fulfillment Adapters:** Currently `api/payment/_doku-orchestration.js` only supports `marketplace_orders` (`marketplace_products`). Missing `source_module` / `source_record_id` abstraction and idempotent Fulfillment Adapters for `events`, `academy`, `cibarani_booking`, `boomboom`, or `kodiba` (if approved).
2. **Centralized `payment_products` / `payment_orders` / `payment_refunds` Support:** Refund workflow (`payment_refunds`) and unified non-marketplace order schema are not yet implemented.
3. **Admin Payment Management & Reconciliation UI (`src/pages/AdminPortalPage.jsx`):** No admin endpoints (`GET /api/admin/payments`, reconciliation mismatches, reports) or admin UI tab exist yet.
4. **Security Hardening:** Tightening `marketplace_products` write rules in `firestore.rules` and adding per-UID rate limiting on order/charge endpoints.
5. **12-Function Vercel Hobby Constraint:** Any new Payment Engine / Admin Payment endpoints **must** be routed through existing dynamic routers (`api/payment/[action].js` or `api/bamboonomic/[action].js`) rather than adding new top-level `.js` files in `api/`.

---

## 12. Proposed Migration Plan

1. **Phase 1 — Core Payment Engine & Rules Hardening:**
   - Generalize `api/payment/_doku-orchestration.js` (or extract `_payment-engine.js` under `api/payment/`) to support `source_module` + `source_record_id` while keeping existing `marketplace_orders` / `payment_intents` / `webhook_events` schemas intact.
   - Add per-UID rate limiting and harden `firestore.rules` for `marketplace_products` (server-admin or verified owner without allowing `merchantType`/`priceIdr` tampering by non-owners).
2. **Phase 2 — Module Fulfillment Adapters (Only Approved Paid Modules):**
   - Implement idempotent Fulfillment Adapters for approved modules (e.g., Marketplace, Paid Events, Cibarani Booking, Paid Academy) without altering free modules or BMC rules.
3. **Phase 3 — Admin Payment Management & Reconciliation:**
   - Add admin actions inside `api/payment/[action].js` (`admin-payments`, `admin-reconciliation`, `admin-retry-fulfillment`) protected by `isServerAdmin`, and add a **Payment Management** tab to `src/pages/AdminPortalPage.jsx`.
4. **Phase 4 — Verification & Controlled Production Rollout:**
   - Run full test suite on Staging/Preview, configure Vercel Production env vars + DOKU Production webhook + `bamboochain-official` YSNJ product tags, then deploy with administrator approval.

---

## 13. Files That Would Need Modification

- `api/payment/[action].js` (keep `<= 12` serverless functions; add generalized order/checkout/admin actions)
- `api/payment/_doku-orchestration.js` (or new `api/payment/_fulfillment-adapters.js`, `api/payment/_reconciliation.js`)
- `firestore.rules` (harden `marketplace_products` and legacy payment collections)
- `src/pages/AdminPortalPage.jsx` (Payment Management, Reconciliation & Reports section)
- Approved module pages (`src/pages/community/EventsPage.jsx`, `src/pages/cibarani/CibaraniBookingPage.jsx`, `src/pages/bamboochain/AcademyPage.jsx`, `src/pages/boomboom/BoomBookPage.jsx`)
- `tests/dokuPayment.test.mjs` (unit & integration tests for multi-module orchestration, fulfillment idempotency, admin RBAC)

---

## 14. Risks and Rollback Strategy

- **Risks:** (a) Exceeding Vercel Hobby 12-function limit if new API files are added outside `_` helpers; (b) `firestore.rules` tightening breaking legitimate UMKM product creation if owner-matching isn't preserved; (c) Enabling untested channels (QRIS) in Production; (d) Breaking existing Midtrans/BMC flows.
- **Rollback Strategy:** All new Payment Engine routes live behind additive actions in `api/payment/[action].js`; existing `doku-*` and `midtrans-*` actions remain backward-compatible. Rollback requires only reverting the commit / redeploying the previous Vercel deployment and `firestore.rules` snapshot without touching Firestore transaction history.

---

## Audit Status

**`READY WITH CONDITIONS`**

Implementation of Phase 1+ (Centralized Payment Engine, Fulfillment Adapters, Admin Payment Dashboard) can proceed safely on Preview/Staging once the Administrator confirms:
1. **Monetization Scope:** Which `Partial payment` / `Planned payment` modules (Events, Academy, Cibarani Booking, BoomBoom, Pre-Order) are approved for DOKU payment integration.
2. **MCC Confirmation:** Exact DOKU merchant MCC code and description from official merchant records.
3. **Production Go-Live Prerequisites (separate from Preview dev):** Setting `DOKU_ENV`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `DOKU_ENABLED_CHANNELS` in Vercel Production, configuring Production webhook URLs in DOKU Back Office, tagging verified YSNJ products in `bamboochain-official`, and resolving QRIS provisioning with DOKU Support (`BRN-0227-1796066007925`).
