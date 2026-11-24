# BAMBOONOMIC — STAGING DEPLOYMENT FINAL REPORT

**Branch:** `bamboonomic-phase2`  
**Target Staging Project:** `bamboochain-staging` (`939000701036`)  
**Vercel Preview URL:** `https://website-yayasan-dga2ppuzq-sultanbantams-projects.vercel.app`  
**Vercel Deployment ID:** `dpl_9r7kxC9RS1YHVv3QdE4Mmq3h3FaH` (`target: preview`, `status: ● Ready`)  
**Status:** **`PARTIALLY DEPLOYED — PREVIEW LIVE ON VERCEL HOBBY; SERVER ENV VARS & LIVE BROWSER SMOKE TEST PENDING OWNER ACTION`**

---

## 1. Vercel Hobby 12-Function Limit Fix (Completed)
- Consolidated `api/payment/midtrans-charge.js`, `api/payment/midtrans-notification.js`, and `api/payment/midtrans-orchestration.js` into underscore-prefixed internal modules (`api/payment/_midtrans-charge.js`, `api/payment/_midtrans-notification.js`, `api/payment/_midtrans-orchestration.js`) served by a single dynamic route **`api/payment/[action].js`**.
- **Total Serverless Functions in `api/`:** **12** (exact match for Vercel Hobby limit):
  1. `api/share.js`
  2. `api/bamboonomic/[action].js`
  3. `api/game/reward.js`
  4. `api/oauth/authorize.js`
  5. `api/oauth/register.js`
  6. `api/oauth/token.js`
  7. `api/oauth/userinfo.js`
  8. `api/payment/[action].js` *(preserves `/api/payment/midtrans-charge`, `/api/payment/midtrans-notification`, `/api/payment/midtrans-orchestration`)*
  9. `api/pi/[action].js`
  10. `api/shipping/rates.js`
  11. `api/sso/mint-token.js`
  12. `api/wallet/[action].js`
- **Deployment Result:** `npx vercel --yes` completed with `status: ok`, `readyState: READY`, `target: preview`.

---

## 2. Environment Variables & Firebase Staging Isolation Audit
Checked via `npx vercel env pull --environment preview` (without printing secret values):
- **6 Frontend `VITE_FIREBASE_*` Variables:** Populated and verified pointing to **`bamboochain-staging`** (`bamboochain-staging.firebaseapp.com`, `bamboochain-staging.firebasestorage.app`).
- **3 Server-Side Variables (Still Empty in Vercel Preview — Action Required):**
  - `FIREBASE_PROJECT_ID` = `""` (empty)
  - `FIREBASE_SERVICE_ACCOUNT` = `""` (empty — `firebase-admin` fails with `Invalid SA object`)
  - `JWT_SECRET` = `""` (empty — `JWT_SECRET_LEN=0`)

---

## 3. Automated Tests & Build Results (All Passed)
- **Unit, Bamboonomic & Midtrans Regression Suite (`node --test tests/bamboonomic.test.mjs tools/marketplace-contract-harness/test/midtrans-orchestration.test.js tools/marketplace-contract-harness/test/midtrans-webhook-repository.test.js`):** **33/33 passed (`1033.02ms`, 0 failed)**.
- **Firebase Auth & Firestore Emulator (`demo-bamboonomic-staging`):** **1/1 passed (`12.58s` test / `14.79s` runner, 0 failed)**.
- **Vite Production Build:** Passed locally (`8.13s`) and on Vercel Preview (`5.66s`).

---

## 4. Live Preview Smoke Test & Production Safety
- **Vercel Deployment Protection:** Direct unauthenticated HTTP requests to `https://website-yayasan-dga2ppuzq-sultanbantams-projects.vercel.app` return the Vercel Authentication SSO gate (`HTTP 200 HTML`), so automated unauthenticated CLI probes cannot reach `/api/*` directly.
- **Live Authenticated Smoke Tests:** Pending owner populating the 3 empty server-side Preview env vars (`FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT` for `bamboochain-staging`, `JWT_SECRET`), redeploying Preview (`npx vercel --yes`), and executing the authenticated browser smoke test on `https://website-yayasan-dga2ppuzq-sultanbantams-projects.vercel.app`.
- **Production Safety:** Zero deployments to Vercel Production, zero connections or writes to `bamboochain-official`, and Stage 2 conversion / Treasury Signer remain disabled (`503 ONCHAIN_PAYOUT_DISABLED`).
