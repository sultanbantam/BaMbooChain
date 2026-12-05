# BAMBOONOMIC — MIGRATION & ROLLBACK PLAN (PHASE 1)

## Migration Strategy (Backward-Compatible, Additive Only)

1. **Preserve Existing Data:** Do NOT drop, truncate, or modify existing `users.walletAddress`, `users.bmcBalance`, `users.transactions`, `validations`, or `boomboom_rewards`.
2. **Seed Configuration Collections:** Initialize `reward_programs` (`prog_default_v1`) and `reward_activity_types` (`ACT01`–`ACT17` with initial 100% weights) idempotently (`set(..., { merge: true })`) only if not already present.
3. **Prevent Double-Payment:**
   - Historical `users.transactions` (`Earn`, `daily check-in`, `referral`) remain valid in `users.bmcBalance`.
   - Bamboonomic only processes new events from the cutover timestamp forward, keyed by `idempotency_key`.
4. **Verification Before Production:** Run automated unit/integration tests with mocked blockchain responses, then verify on staging with test accounts before enabling production payouts.

## Rollback Procedure

1. Disable Bamboonomic event ingestion and claim endpoints by setting `reward_programs/prog_default_v1.status = 'PAUSED'`.
2. Existing `AuthContext.jsx`, `TokenWalletPage.jsx`, `Web3Context.jsx`, and `functions/index.js` continue operating normally with zero schema dependency on `reward_*` collections.
3. Any erroneous `reward_ledger` credit is corrected via an explicit `REVERSAL` ledger entry — never by deleting records.
