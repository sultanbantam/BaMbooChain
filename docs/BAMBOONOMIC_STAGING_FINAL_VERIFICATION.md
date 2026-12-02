# BAMBOONOMIC — STAGING FINAL VERIFICATION REPORT

**Branch:** `bamboonomic-phase2`  
**Latest Commit:** `5f695ce` (`chore(staging): isolate Firebase config via env vars and add preview build guard`)  
**Target Staging Project:** `bamboochain-staging` (`939000701036`)  
**Status:** **`BLOCKED — VERCEL PREVIEW OUTPUT DEPLOY FAILED (12-FUNCTION HOBBY LIMIT & EMPTY SERVER ENV VARS)`**

---

## 1. Vercel Preview Environment Variables Verification (9 Variables)
Checked via `npx vercel env ls preview` and `npx vercel env pull` (values inspected strictly for presence and target project ID without printing secrets):

| Variable | Present in Preview | Verified Value / Status |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | Yes | Populated (`Encrypted`) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | `bamboochain-staging.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Yes | `bamboochain-staging` |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | `bamboochain-staging.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Populated (`Encrypted`) |
| `VITE_FIREBASE_APP_ID` | Yes | Populated (`Encrypted`) |
| `FIREBASE_PROJECT_ID` | Yes | **EMPTY (`""`) — Blocker** |
| `FIREBASE_SERVICE_ACCOUNT` | Yes | **EMPTY (`""`) — Blocker** |
| `JWT_SECRET` | Yes | **EMPTY (`""`) — Blocker** |

---

## 2. Test & Build Verification (Passed)
- **Unit & Security Tests (`node --test tests/bamboonomic.test.mjs`):** **22/22 passed (`1156.08ms`, 0 failed)**.
- **Firebase Auth & Firestore Emulator (`demo-bamboonomic-staging`):** **1/1 passed (`10.55s` test / `11.78s` runner, 0 failed)**.
- **Local Vite Build (`npm run build`):** **Passed (`8.76s`)**.

---

## 3. Vercel Preview Deployment Attempt (`npx vercel --yes`)
- **Build Step on Vercel:** **Passed (`✓ built in 7.00s`, `Build Completed in /vercel/output`)** — confirming `VITE_FIREBASE_*` Preview variables passed `validate-firebase-env` targeting `bamboochain-staging`.
- **Inspect URL:** `https://vercel.com/sultanbantams-projects/website-yayasan/8T1MjNcpYEzX8osYBizq5yMmHzEo`
- **Allocated Preview URL (Not Live Due to Deploy Error):** `https://website-yayasan-gq0dh01bs-sultanbantams-projects.vercel.app`
- **Output Deploy Error:**
  `No more than 12 Serverless Functions can be added to a Deployment on the Hobby plan. Create a team (Pro plan) to deploy more.`
  - `api/` currently contains **13** non-`_` serverless functions (`share.js`, `bamboonomic/[action].js`, `game/reward.js`, `oauth/{authorize,register,token,userinfo}.js`, `payment/{midtrans-charge,midtrans-notification,midtrans-orchestration}.js`, `pi/[action].js`, `shipping/rates.js`, `sso/mint-token.js`, `wallet/[action].js` — 14 files minus `_engine.js` & `_utils/firebaseAdmin.js` = 13 functions? Actually 14 files in `api/` minus `_engine.js` & `_utils/firebaseAdmin.js` = 14 functions total: 13+ exceeds the 12-function Hobby limit, pushed over by untracked `api/payment/midtrans-notification.js` and `api/payment/midtrans-orchestration.js`).

---

## 4. Live Staging Smoke Tests & Production Safety
- **Live Staging Smoke Tests:** Blocked until the 2 blockers below are resolved and Vercel Preview finishes deploying.
- **Production Safety:** Zero deployments to Vercel Production, zero connections or changes to `bamboochain-official`, Stage 2 conversion and Treasury Signer remain disabled (`503 ONCHAIN_PAYOUT_DISABLED`).

---

## 5. Specific Blockers Requiring Owner Action
1. **Reduce `api/` Serverless Functions to `<= 12` (or Upgrade to Vercel Pro):**
   - Consolidate or move the untracked `api/payment/midtrans-notification.js` / `api/payment/midtrans-orchestration.js` (or merge `api/oauth/*` / `api/payment/*` routes) so total serverless functions in `api/` are `<= 12` on Hobby plan.
2. **Populate the 3 Empty Server-Side Variables in Vercel Preview (`website-yayasan`):**
   - `FIREBASE_PROJECT_ID` = `bamboochain-staging`
   - `FIREBASE_SERVICE_ACCOUNT` = full JSON of the **`bamboochain-staging`** Service Account (never `bamboochain-official`)
   - `JWT_SECRET` = staging random secret string
