# BAMBOONOMIC — ARCHITECTURE DESIGN (PHASE 1)

## 1. High-Level Architecture

Bamboonomic extends BaMbooChain as a modular, additive reward infrastructure without replacing Firebase Auth, `users/{uid}`, `Web3Context`, or existing Cloud Functions.

```
[17 Existing Modules] ──► [Event Adapter Service] ──► [Bamboonomic API / Engine]
                                                            │
      ┌─────────────────────────────────────────────────────┼───────────────────────────────┐
      ▼                                                     ▼                               ▼
[Idempotency & Anti-Fraud]                     [Budget & Allocation Engine]      [Immutable Reward Ledger]
      │                                                     │                               │
      └─────────────────────────────────────────────────────┴───────────────────────────────┘
                                                            │
                                                            ▼
                                            [Claim & Payout Queue]
                                       (Off-chain Credit + On-chain BSC Queue)
```

## 2. Core Components

1. **Activity Event Adapter (`src/services/bamboonomic/bamboonomicAdapter.js` & `api/bamboonomic/`):**
   - Normalizes events from all 17 categories (`ACT01`–`ACT17`) into a canonical `reward_events` payload with deterministic `idempotency_key = "${activityType}:${sourceModule}:${sourceRecordId}:${userId}"`.
   - Never trusts client-supplied `userId` for server-side reward approval; verifies Firebase ID Token / JWT.
2. **Configurable Allocation & Budget Engine:**
   - Reads weights (`ACT01`–`ACT17`, totaling 100%) and period budgets from `reward_programs` and `reward_allocations` in Firestore.
   - Any admin change to weights writes an immutable entry to `reward_admin_logs` and only applies to future calculations.
3. **Deterministic Scoring & Accounting:**
   - Formula: `reward_score = base_weight * quality_score * verification_score * impact_multiplier`.
   - Converts score to **integer micro-BMC** (`1 BMC = 1_000_000 microBmc`) to eliminate floating-point drift.
   - Enforces daily/weekly/monthly/one-time caps, remaining category budget, and anti-fraud checks before creating an `APPROVED` ledger entry.
4. **Role-Separated Governance:**
   - **Reviewer:** Can inspect evidence and mark `VERIFIED` / `REJECTED` (`reward_events`).
   - **Reward Manager:** Can configure allocations/rules and approve claims.
   - **Treasury:** Authorized to execute/reconcile on-chain BSC payouts (`reward_payouts`).
5. **Blockchain Distribution Integration:**
   - Reads existing `BMC_CONTRACT_ADDRESS` (`0x812d9709f0A53982606b823Ee61d5CA216F7F9c0`) on BNB Smart Chain (`56`).
   - Development/staging defaults to `TEST_MODE` (`payout_status = 'QUEUED_FOR_TREASURY'` or `'SIMULATED_CONFIRMED'` in test harnesses) so no real BMC transfers occur without explicit authorization.
