# BAMBOONOMIC — FINAL SECURITY AUDIT

**Branch:** `bamboonomic-phase2`  
**Audit Date:** 2026-11-24

---

## 1. Authentication, Authorization & Secrets
- **Firebase ID Token Verification:** All `/api/bamboonomic/*` actions verify `Authorization: Bearer <idToken>` via `admin.auth().verifyIdToken(idToken)` before resolving the actor from `users/{uid}`. Unauthenticated or invalid tokens receive HTTP `401`.
- **RBAC Enforcement:**
  - `verifyEvent`, `executeKnowledgeReward`, `executeValidationApproval`, and `getAdminOverview` require `REVIEWER` / `REWARD_MANAGER` / `ADMIN` (or verified validator with `stakedBalance >= 10`) checked server-side from `users/{uid}` via Firebase Admin SDK.
  - `updateAllocation` requires `REWARD_MANAGER` / `ADMIN`.
  - `approveAndQueuePayout` and `reverseLedgerEntry` require `TREASURY` / `ADMIN` or `REWARD_MANAGER` / `ADMIN`.
- **Mock Payout Disabled (`503 ONCHAIN_PAYOUT_DISABLED`):**
  - `createMockBlockchainClient` has been removed from `api/bamboonomic/[action].js`.
  - `POST /api/bamboonomic/admin-approve` verifies `TREASURY` role (`403` otherwise) and fails closed with HTTP `503 ONCHAIN_PAYOUT_DISABLED` while no verified Stage 2 Treasury Signer is active.
  - `approveAndQueuePayout` in `api/bamboonomic/_engine.js` defaults `blockchainClient = null`, rejects missing or mock clients (`isMock === true`), and rejects any `0xmock_*` transaction hash so no `PAID` or `CONFIRMED` status can ever be fabricated.
  - `BamboonomicAdminPanel.jsx` and `BamboonomicDashboardPage.jsx` disable payout execution and hide `0xmock_*` explorer links.
- **Firebase Auth Custom Claims Alignment:**
  - Server API `/api/bamboonomic/*` reads `users/{uid}` directly via Firebase Admin SDK (`isAdmin`, `role`, `bamboonomicRole`), so existing admin accounts work without Custom Claims.
  - `firestore.rules` `isServerAdmin()` checks Firebase Auth Custom Claims (`request.auth.token.admin == true || request.auth.token.role == 'admin_yayasan'`) for direct client writes to legacy admin collections. Owner must run an out-of-band Custom Claims sync script on verified admin UIDs before deploying `firestore.rules`.
- **Fail-Closed `JWT_SECRET`:** `api/wallet/[action].js`, `api/game/reward.js`, `api/oauth/token.js`, and `api/oauth/userinfo.js` return HTTP `503` when `process.env.JWT_SECRET` is unset (tested in `tests/bamboonomic.test.mjs`).

## 2. Balance Mutation & Concurrency Integrity
- **Zero Client-Side Balance Increments:** Repository-wide audit confirms zero `bmcBalance: increment(...)`, `stakedBalance: increment(...)`, or `claimedReferrals: arrayUnion(...)` writes remain in `src/`.
- **Atomic Firestore Transactions (`api/bamboonomic/_engine.js`):**
  - All reads (`tx.getDoc` / `tx.listDocs`) execute strictly before all writes (`tx.setDoc`) in every transaction (including `executeValidationApproval`, fixed during Phase 2.4 emulator testing).
  - `requestClaim` reads `userDoc`, `program`, `reward_claims`, and `reward_ledger` inside `store.runTransaction` so concurrent parallel claims cannot overdraw or create negative balances (verified in Firebase Firestore Emulator).
  - `submitEvent` ignores client-supplied `qualityScore` / `impactMultiplier` on `POST /api/bamboonomic/events`; auto-verified activities (`requires_manual_review: false`) compute rewards strictly server-side at `1.0` multipliers within category caps and remaining budgets.

## 3. Anti-Fraud & Firestore Rules (`firestore.rules`)
- **Direct Client Write Blocking:** `firestore.rules` blocks clients from creating accounts with `bmcBalance != 0`, modifying `bmcBalance`, `stakedBalance`, `isAdmin`, `role`, `bamboonomicRole`, `claimedReferrals`, `kycStatus: 'verified'`, `verifiedExternalWallet`, or writing to any `reward_*` or `reward_conversion_*` collection (`PERMISSION_DENIED` verified in Firestore Emulator).
- **Anti-Fraud Rules (`validateAntiFraud`):** Blocks duplicate `idempotency_key`, enforces `one_time_only` on `ACT01`/`ACT02`/`ACT04`, blocks self-referral and duplicate referral on `ACT03`, blocks self-engagement on `ACT12`/`ACT13`, blocks empty status on `ACT13`, and blocks duplicate `evidence_ref`.

## 4. Residual Findings / Operational Notes
- `AuthContext.jsx` retains a `try/catch`-guarded legacy client auto-verify check (`isUserAdminAccount`) and plantation donation log `transactions: arrayUnion(...)`; under `firestore.rules`, unauthorized role/balance escalation fails closed with `PERMISSION_DENIED`.
- `api/wallet/[action].js` (`pay`) and `api/game/reward.js` do not execute direct Firestore balance mutations; they remain guarded by `JWT_SECRET` fail-closed checks (`503`) and bearer verification (`401`).
