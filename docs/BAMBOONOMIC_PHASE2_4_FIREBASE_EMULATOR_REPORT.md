# BAMBOONOMIC PHASE 2.4 — FIREBASE EMULATOR VALIDATION REPORT

**Branch:** `bamboonomic-phase2`  
**Isolated Project ID:** `demo-bamboonomic-staging` (Production `bamboochain-official` was NEVER used or modified)  
**Emulator Command:** `npx firebase emulators:exec --project demo-bamboonomic-staging --only auth,firestore "node --test tests/bamboonomic.emulator.test.mjs"`

---

## 1. Emulator Test Results (Actual Observed Output)
- **Status:** **PASSED (1/1 suite, 0 failed, 12.83s test / 13.54s runner)** against live local Auth Emulator (`127.0.0.1:9099`) and Firestore Emulator (`127.0.0.1:8080`) enforcing `firestore.rules`.
- **Two Real Firestore Bugs Caught & Fixed During Emulator Validation (`api/bamboonomic/_engine.js`):**
  1. `executeValidationApproval`: Refactored `store.runTransaction` so all `tx.getDoc` reads (`validations`, `users`, `plantings`) execute **before** any `tx.setDoc` writes (real Firestore rejects reads after writes inside a transaction).
  2. `requestClaim`: Moved `userDoc`, `program`, and `reward_ledger` balance reads **inside** `store.runTransaction` so concurrent claims cannot bypass `claimable_micro_bmc` checks.
- **Verified Behaviors:**
  1. **Firebase Authentication:** Created and authenticated test accounts (`user1`, `user2`, `reviewer`) via Firebase Auth Emulator.
  2. **Firestore Security Rules (`firestore.rules`):**
     - Rejected creating `users/{uid}` with non-zero `bmcBalance` (`PERMISSION_DENIED`).
     - Allowed creating valid zero-balance `users/{uid}` profile, updating `bioText`, and submitting `kycStatus: 'pending'`.
     - Rejected direct client updates to `bmcBalance`, `kycStatus: 'verified'`, `isAdmin: true`, and `reward_ledger` (`PERMISSION_DENIED`).
     - Allowed legitimate client write to `plantings` (`userId == auth.uid`).
  3. **Server-Side `FirestoreBamboonomicStore` Transactions:**
     - Event registration (`+1.0` BMC), attendance (`+0.5` BMC), and organizer (`+5.0` BMC) rewards.
     - Login referral claim (`+0.5` BMC once) and second-login deduplication.
     - Daily check-in (`+0.001` BMC) and daily mission (`+0.5` BMC).
     - Spend (`-1` BMC), KoDiBa stake (`-2` BMC), and Gift (`-1` BMC from sender, `+1` BMC to receiver).
     - Validation approval (`+2.0` BMC submitter reward).
     - **Concurrent Claims (`Promise.allSettled`):** 1 claim succeeded, 1 concurrent overdraw claim rejected — zero negative balance.

## 2. Full-Repository Security & Mutation Audit Findings
- **Zero remaining `bmcBalance: increment(...)`, `stakedBalance: increment(...)`, or `claimedReferrals: arrayUnion(...)` in `src/`.**
- **KYC Rule Adjustment Applied:** Updated `firestore.rules` to allow `kycStatus == 'pending'` during owner profile submission while blocking `'verified'` from clients.
- **Note on Remaining Client Writes to `users/{uid}`:**
  - `AuthContext.jsx` line 520 (`isUserAdminAccount` client auto-verify) and line 1276 (`transactions: arrayUnion(newTx)` for plantation donation) write to `users/{uid}` (`transactions` is allowed for non-balance logging; line 520 is wrapped in `try/catch` and safely fails closed under strict rules).
  - `ProfilePage.jsx` updates non-financial profile fields (`avatarUrl`, `bannerUrl`, `cvFile`, `bioText`), which are permitted by `firestore.rules`.

## 3. Remaining Blockers Before Production Rollout
1. **Deploy `firestore.rules` & Cloud Functions / Vercel Env Vars (`JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT`)** only after project-owner approval.
2. **Stage 2 Conversion & Treasury Signer** remain intentionally disabled (`createMockBlockchainClient` only).
3. **Production Deployment** intentionally held pending explicit owner approval.
