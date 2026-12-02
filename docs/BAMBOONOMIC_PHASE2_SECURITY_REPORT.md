# BAMBOONOMIC — PHASE 2 SECURITY REPORT

**Branch:** `bamboonomic-phase2`  
**Status:** Hardened locally; staging Firebase emulator/project verification documented below.

## 1. JWT Secret Hardening (Fail-Closed)
Removed all hardcoded `'fallback_bamboochain_secret_key_123'` fallbacks from:
- `api/wallet/[action].js`
- `api/game/reward.js`
- `api/oauth/token.js`
- `api/oauth/userinfo.js`

All four endpoints now fail closed with HTTP `503` when `process.env.JWT_SECRET` is unset (verified by automated test in `tests/bamboonomic.test.mjs`).

## 2. Server-Side Reward & Role Enforcement
- `api/bamboonomic/[action].js` verifies Firebase ID Tokens (`admin.auth().verifyIdToken`) and resolves roles exclusively from Firestore `users/{uid}` (ignoring any client-supplied `userId` or role fields).
- `REVIEWER` cannot execute `approveAndQueuePayout` (`TREASURY` or `ADMIN` required) or `updateAllocation` (`REWARD_MANAGER` or `ADMIN` required).

## 3. Firestore Security Rules (`firestore.rules`)
Created `firestore.rules` (not yet deployed to production) that:
- Blocks client writes to `users/{uid}` affecting `bmcBalance`, `stakedBalance`, `isAdmin`, `role`, `bamboonomicRole`, `kycStatus`, `claimedReferrals`, `verifiedExternalWallet`, and `externalWalletVerifiedBySignature`.
- Sets `allow write: if false;` on all `reward_*` collections so only Firebase Admin SDK / Cloud Functions can mutate reward state.
- Preserves existing user-owned writes for `plantings`, `maintenances`, `harvests`, `utilizations`, `cultivations`, `taxonomies`, and `boomboom_*`.
