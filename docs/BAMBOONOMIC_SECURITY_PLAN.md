# BAMBOONOMIC — SECURITY PLAN (PHASE 1)

1. **Authentication & Identity:** Every API endpoint verifies a Firebase ID Token (`admin.auth().verifyIdToken`) or signed OAuth JWT. Client-supplied `userId` in request bodies is ignored.
2. **Role-Based Access Control (RBAC):**
   - `REVIEWER`: Can verify/reject `reward_events` only. Cannot modify budgets, reverse ledger entries, or trigger payouts.
   - `REWARD_MANAGER`: Can configure `reward_allocations`, approve claims, and issue `REVERSAL` entries.
   - `TREASURY`: Can process/confirm `reward_payouts`.
   - `ADMIN`: Full oversight with mandatory audit logging.
3. **Idempotency & Replay Protection:** Every `reward_events` and `reward_claims` record requires a deterministic `idempotency_key`. Duplicate submissions return the existing record without crediting twice.
4. **Integer Micro-BMC Accounting:** All balance, budget, cap, and payout calculations use integer micro-units (`1 BMC = 1,000,000 microBmc`) inside Firestore `runTransaction` to prevent race conditions and floating-point rounding bugs.
5. **Anti-Fraud Controls:**
   - Self-referral blocking (`referrer_id === referred_id`).
   - Duplicate evidence hash/URL detection.
   - Daily/weekly/monthly per-user and per-activity caps.
   - Manual review gate for high-impact activities (`ACT05`, `ACT06`, `ACT07`, `ACT10`, `ACT14`, `ACT16`, `ACT17`).
6. **Secret & Key Hygiene:** No BSC private keys or seed phrases are ever stored in `src/`, `android/`, or client bundles. On-chain transfers remain in `TEST_MODE` until an isolated server-side Treasury Signer is authorized.
