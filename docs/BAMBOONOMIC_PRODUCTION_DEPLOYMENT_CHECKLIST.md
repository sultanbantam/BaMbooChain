# BAMBOONOMIC — PRODUCTION DEPLOYMENT CHECKLIST & FINAL PREFLIGHT

**Branch:** `bamboonomic-phase2`  
**Verified Commit:** `cbe3156` (`40 files changed, 14127 insertions(+), 3009 deletions(-)`)  
**Target Firebase Project:** `bamboochain-official` *(DO NOT modify until blockers below are resolved and owner approves)*  
**Preflight Status:** **`READY FOR STAGING DEPLOYMENT`**

---

## 1. Commit & Repository Audit (`cbe3156`)
- Verified via `git show --stat cbe3156`:
  - Backend: `api/bamboonomic/[action].js`, `api/bamboonomic/_engine.js`, `api/wallet/[action].js`, `api/game/reward.js`, `api/oauth/token.js`, `api/oauth/userinfo.js`.
  - Frontend: `src/services/bamboonomic/*`, `src/components/bamboonomic/BamboonomicAdminPanel.jsx`, `src/pages/bamboochain/BamboonomicDashboardPage.jsx`, `src/context/AuthContext.jsx`, `src/context/BambupediaContext.jsx`, `src/context/MarketplaceContext.jsx`, plus all 17 activity module integrations.
  - Rules & Config: `firestore.rules`, `firebase.json`, `package.json`, `package-lock.json`.
  - Tests & Docs: `tests/bamboonomic.test.mjs` (22/22 passed), `tests/bamboonomic.emulator.test.mjs` (1/1 passed), and 5 `docs/BAMBOONOMIC_*` reports.
- `vercel.json` verified: `buildCommand: "npm run build"`, `outputDirectory: "dist"`, SPA rewrite excludes `/api/`, ensuring `/api/bamboonomic/[action]` routes cleanly.
- `src/firebase/config.js` verified: uses `bamboochain-official` web SDK config directly (no `VITE_*` env vars required for Firebase client).

---

## 2. Vercel Environment Variables Verification
Ensure the following are configured in **Vercel Project Settings -> Environment Variables (Production)** before deploying (do NOT commit or print values):

| Variable | Required By | Behavior if Missing |
|---|---|---|
| `JWT_SECRET` | `api/wallet/[action].js`, `api/game/reward.js`, `api/oauth/token.js`, `api/oauth/userinfo.js` | Fails closed with HTTP `503` |
| `FIREBASE_SERVICE_ACCOUNT` *(or `FIREBASE_PROJECT_ID` + `FIREBASE_PRIVATE_KEY` + `FIREBASE_CLIENT_EMAIL`)* | `api/_utils/firebaseAdmin.js` -> all `/api/bamboonomic/*` endpoints | Fails closed with HTTP `503 Firebase Admin not configured on server.` |
| `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` | `api/payment/midtrans-charge.js` | Existing payment gateway |
| `PI_API_KEY`, `BITESHIP_API_KEY`, `WHALE_OF_SAVU_CLIENT_SECRET` | `api/pi/[action].js`, `api/shipping/rates.js`, `api/oauth/token.js` | Existing ecosystem integrations |

---

## 3. Firebase Admin SDK & Server-Side Connectivity Check
- `api/_utils/firebaseAdmin.js` initializes `firebase-admin` from `process.env.FIREBASE_SERVICE_ACCOUNT` (parsed JSON) or split `FIREBASE_PROJECT_ID`/`FIREBASE_CLIENT_EMAIL`/`FIREBASE_PRIVATE_KEY`.
- All `/api/bamboonomic/[action].js` routes verify `Authorization: Bearer <Firebase ID Token>` via `admin.auth().verifyIdToken(idToken)` and load actor roles from `users/{uid}`.
- Admin actions (`admin-overview`, `admin-verify`, `admin-approve`, `admin-allocations`, `admin-reverse`, `balance-validation-approve`, `balance-knowledge-reward`) enforce server-side RBAC via `hasBamboonomicRole`.

---

## 4. Firestore Rules Compatibility (`firestore.rules`)
- **Protected Fields (`users/{uid}`):** Blocks client creation with `bmcBalance != 0`, `stakedBalance != 0`, or `isAdmin == true`; blocks client updates to `bmcBalance`, `stakedBalance`, `isAdmin`, `role`, `bamboonomicRole`, `claimedReferrals`, `verifiedExternalWallet`, `externalWalletVerifiedBySignature`, `custodialVerified`; allows `kycStatus: 'pending'` submission while blocking `'verified'`.
- **Bamboonomic Collections (`reward_*` & `reward_conversion_*`):** Client writes strictly `false`; reads restricted to owner (`user_id == request.auth.uid` / `uid == request.auth.uid`) or `isServerAdmin()`.
- **Legacy Features Preserved:** `plantings`, `maintenances`, `harvests`, `utilizations`, `cultivations`, `taxonomies`, `boomboom_*`, `marketplace_*`, `dao_*`, `community_events`, `event_registrations`, `event_attendance`, `statuses`, `page_*`, `uganda_*`.
- **Compatibility Warning:** `isServerAdmin()` checks Firebase Auth Custom Claims (`request.auth.token.admin == true || request.auth.token.role == 'admin_yayasan'`). Admin users who only have Firestore `users/{uid}.isAdmin` without Custom Claims will work in `/api/bamboonomic/*` (which reads Firestore via Admin SDK), **but** will receive `PERMISSION_DENIED` on direct client writes to `academy_courses`, `projects`, `validations`, `bamboo_partners`, etc. until Custom Claims are synced.

---

## 5. Mock Blockchain & Stage 2 Conversion Check
- **Stage 2 Conversion:** Collections `reward_conversion_policies`, `reward_conversion_snapshots`, `reward_conversion_requests`, `reward_conversion_payouts` are read-only from client and have **no active conversion or on-chain transfer endpoint**.
- **Mock Payout Disabled (`503 ONCHAIN_PAYOUT_DISABLED`):**
  - `createMockBlockchainClient` has been removed from `api/bamboonomic/[action].js`.
  - `POST /api/bamboonomic/admin-approve` verifies `TREASURY` role (`403` otherwise) and returns HTTP `503 ONCHAIN_PAYOUT_DISABLED` while no verified Stage 2 Treasury Signer is active.
  - `approveAndQueuePayout` in `api/bamboonomic/_engine.js` defaults `blockchainClient = null` and rejects mock clients (`isMock === true`) or `0xmock_*` hashes (`503 ONCHAIN_PAYOUT_DISABLED`).
  - `BamboonomicAdminPanel.jsx` disables the payout button and `BamboonomicDashboardPage.jsx` hides `0xmock_*` explorer links.

### Safe Firebase Auth Custom Claims Sync Procedure (Out-of-Band Owner Action)
1. Never assume Firestore `users/{uid}.isAdmin` automatically grants Firebase Auth Custom Claims (`isServerAdmin()` in `firestore.rules`).
2. Before deploying `firestore.rules` to production, the project owner should run a verified Admin SDK one-off script locally (using `FIREBASE_SERVICE_ACCOUNT`, never committed to git):
   - Query `users` where `isAdmin == true` or `role == 'admin_yayasan'`.
   - Inspect and confirm the exact UID list manually.
   - Preserve existing claims via `const u = await admin.auth().getUser(uid); await admin.auth().setCustomUserClaims(uid, { ...(u.customClaims || {}), admin: true, role: 'admin_yayasan' });`.
   - Instruct admins to sign out and sign back in to refresh their ID token.

---

## 6. Ordered Deployment Sequence & Rollback Procedure

### Deployment Sequence (Execute ONLY After Blockers Cleared)
1. **Verify Vercel Env Vars:** Confirm `JWT_SECRET` and `FIREBASE_SERVICE_ACCOUNT` are set in Vercel Production.
2. **Backup Current Production Rules:** Export existing `firestore.rules` from Firebase Console or CLI before overwriting.
3. **Deploy Firestore Rules:**
   ```bash
   npx firebase deploy --only firestore:rules --project bamboochain-official
   ```
4. **Sync Admin Custom Claims:** Ensure all production admin Firebase Auth UIDs have `{ admin: true, role: 'admin_yayasan' }` custom claims.
5. **Deploy Application (Vercel):** Merge/push approved branch to production branch or trigger Vercel production deploy (`npm run build`).
6. **Run Post-Deploy Smoke Tests (Section 7).**

### Rollback Procedure
- **Application Rollback:** In Vercel Dashboard -> Deployments -> select previous stable deployment -> **Promote to Production** (or `git revert cbe3156` and redeploy).
- **Firestore Rules Rollback:** Re-deploy the backed-up previous `firestore.rules` via Firebase Console Rules History (**Restore** previous version) or `npx firebase deploy --only firestore:rules --project bamboochain-official`.

---

## 7. Post-Deployment Smoke Test Checklist
- [ ] **Auth & User Profile:** Sign in with test account; verify `users/{uid}` loads existing `bmcBalance` and `walletAddress` untouched.
- [ ] **Direct Tamper Blocked:** Attempt client-side `updateDoc` on `users/{uid}` setting `bmcBalance` or `isAdmin: true` -> must return `PERMISSION_DENIED`.
- [ ] **Internal Balance Operations:** Test `spendBmc`, `completeDailyMission`, `joinKodibaTier` -> verify `/api/bamboonomic/balance-*` returns `200` and updates balance/transactions cleanly.
- [ ] **Referral (`ACT03`):** Verify login referral check runs without error and blocks self/duplicate referrals.
- [ ] **Event (`ACT15`):** Register for an event -> verify idempotent `+1 BMC` reward and ledger entry.
- [ ] **User Dashboard & Ledger:** Open `/bamboonomic` -> verify KPI cards, 17 activity pillars, `ACTIVITIES`, `REWARDS`, and `LEDGER` tabs match `users/{uid}.transactions` and `reward_ledger`.
- [ ] **Admin Panel:** Open Admin Portal -> Bamboonomic tab as admin -> verify `GET /api/bamboonomic/admin-overview` loads pending events, allocations, ledger, and audit logs; verify ordinary user receives `403`.
- [ ] **Stage 2 Guard:** Confirm no real BSC transfer or Stage 2 conversion can be triggered.

---

## 8. Final Preflight Decision: `READY FOR STAGING DEPLOYMENT`

### Operational Prerequisites Before Live Production Rollout
1. **Vercel Production Secrets:** Confirm `JWT_SECRET` and `FIREBASE_SERVICE_ACCOUNT` are set in Vercel Production Environment Variables.
2. **Production `firestore.rules` & Admin Custom Claims:** Sync Custom Claims on verified admin UIDs (Section 5) before deploying `firestore.rules` to `bamboochain-official`.
3. **Stage 2 On-Chain Payouts:** Remains disabled (`503 ONCHAIN_PAYOUT_DISABLED`) until Treasury Signer and conversion policy are explicitly authorized.
