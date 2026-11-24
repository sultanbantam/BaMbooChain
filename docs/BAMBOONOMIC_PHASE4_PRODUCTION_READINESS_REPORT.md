# BAMBOONOMIC — PHASE 4 PRODUCTION READINESS REPORT

**Branch:** `bamboonomic-phase2`  
**Baseline Commit:** `f7ecee7` (Phase 3.1 verified on Vercel Preview & `bamboochain-staging`)  
**Target Production:** `bamboochain-official` (untouched)  
**Recommendation:** **`NO-GO` (Immediate Deploy Blocked by Missing Production Env Vars & Owner Prerequisites; `GO` for Controlled Pilot After Prerequisites Completed)**

---

## 1. Vercel Production Configuration Audit (`npx vercel env ls production`)
Read-only audit of `sultanbantams-projects/website-yayasan` Production environment (zero values printed or modified):

### Currently Present in Production (4 Variables)
- `FIREBASE_PROJECT_ID` (`Encrypted`, Production)
- `FIREBASE_CLIENT_EMAIL` (`Encrypted`, Production)
- `FIREBASE_PRIVATE_KEY` (`Encrypted`, Production) *(supported by `api/_utils/firebaseAdmin.js` split-credential path)*
- `VITE_OPENAI_API_KEY` (`Encrypted`, Production)

### Missing / Required Before Production Build & Deploy (**Blockers**)
1. **6 Frontend Firebase Web SDK Variables (`VITE_FIREBASE_*`):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` are **NOT set** in Vercel Production. `vite.config.js` (`validate-firebase-env`) will **block** the Production build until all 6 are added for `bamboochain-official`.
2. **`JWT_SECRET`:** **NOT set** in Vercel Production. Without it, `api/wallet/[action].js`, `api/game/reward.js`, `api/oauth/token.js`, and `api/oauth/userinfo.js` fail closed with HTTP `503`.

---

## 2. Firebase Production (`bamboochain-official`) Readiness Audit
*(Read-only architectural audit; `bamboochain-official` was not accessed or modified.)*
- **Firestore Security Rules (`firestore.rules`):**
  - Blocks client creation with non-zero `bmcBalance` / `stakedBalance` or `isAdmin: true`.
  - Blocks client updates to `bmcBalance`, `stakedBalance`, `isAdmin`, `role`, `bamboonomicRole`, `claimedReferrals`, `verifiedExternalWallet`, `externalWalletVerifiedBySignature`, `custodialVerified`, and `kycStatus: 'verified'`.
  - Blocks all client writes (`allow write: if false`) to `reward_*` and `reward_conversion_*` collections.
- **Admin Role & Custom Claims Requirement:**
  - Server API `/api/bamboonomic/*` checks `users/{uid}` via Firebase Admin SDK.
  - `firestore.rules` `isServerAdmin()` requires Firebase Auth Custom Claims (`admin: true` or `role: 'admin_yayasan'`). Production admin UIDs must receive Custom Claims before `firestore.rules` is deployed.
- **Stage 1 Internal Wallet & Stage 2 Isolation:**
  - `users/{uid}.bmcBalance` and `walletAddress` remain Stage 1 off-chain internal ledger fields.
  - `admin-approve` returns `503 ONCHAIN_PAYOUT_DISABLED` (no `createMockBlockchainClient`, no `0xmock_*` payouts, no Treasury Signer, no Stage 2 conversion).
  - `runtime-health` returns `404` when `VERCEL_ENV === 'production'`.
  - `staging-bootstrap-admin` returns `404` when `VERCEL_ENV !== 'preview'`.

---

## 3. Summary of Risks & Required Owner Approvals
1. **Missing Vercel Production Env Vars (`VITE_FIREBASE_*` x6, `JWT_SECRET`):** Must be populated for `bamboochain-official` before `vercel --prod`.
2. **Legacy Admin Custom Claims Drift:** Admins without Auth Custom Claims will get `PERMISSION_DENIED` on direct Firestore writes to legacy admin collections until synced.
3. **Production Data Backup:** Full Firestore export of `bamboochain-official` must be taken prior to deploying `firestore.rules` or pilot activation.
4. **Stage 2 Policy Lock:** Owner approval required to keep Stage 2 (`ONCHAIN_PAYOUT_DISABLED`) disabled throughout Stage 1 pilot.
