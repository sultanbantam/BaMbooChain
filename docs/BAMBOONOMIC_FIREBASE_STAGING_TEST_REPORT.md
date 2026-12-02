# BAMBOONOMIC — FIREBASE STAGING TEST REPORT

## 1. Local Automated Suite (`tests/bamboonomic.test.mjs`)
- **Status:** Executed locally against `InMemoryBamboonomicStore`, `ethers.Wallet`, and `createMockBlockchainClient` (`TEST_MODE`).
- **Scope Verified:** 17-category 100% weight check, idempotency, anti-fraud (self/circular/duplicate referral), unverified reward blocking, budget enforcement, RBAC separation (`REVIEWER` vs `TREASURY`), failed TX handling, ledger reversal, wallet signature verification, cross-account wallet hijack protection, and fail-closed `JWT_SECRET` checks.

## 2. Firebase Staging / Emulator Verification Status
- **Status:** **Not executed against live Firebase Staging / Emulator in this environment** (no Firebase Emulator Suite or staging service-account credentials are configured in the local sandbox).
- **Required Staging Verification Checklist (Before Production):**
  1. Deploy `firestore.rules` to isolated staging Firebase project (`firebase deploy --only firestore:rules`).
  2. Run client SDK test confirming direct `updateDoc` on `users/{uid}.bmcBalance` and `reward_ledger` is rejected with `PERMISSION_DENIED`.
  3. Test `/api/bamboonomic/summary`, `/events`, `/claim`, `/link-wallet`, and `/reconcile-referral` with real Firebase ID Tokens on staging Vercel preview.
  4. Confirm existing `claimDailyCheckin`, `transferBmcSecure`, and `approveValidationSecure` Cloud Functions continue passing.
