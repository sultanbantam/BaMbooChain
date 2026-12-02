# BAMBOONOMIC — DATABASE DESIGN (PHASE 1)

Database Engine: **Cloud Firestore** (`bamboochain-official`), additive collections alongside existing `users`, `validations`, `knowledge_items`, `plantings`, etc.

## Collections & Schemas

1. **`reward_programs`** (`prog_default_v1`): `id`, `name`, `total_budget_micro_bmc`, `spent_budget_micro_bmc`, `period_start`, `period_end`, `min_claim_micro_bmc`, `expiration_days`, `status` (`ACTIVE` | `PAUSED`).
2. **`reward_activity_types`** (`ACT01`..`ACT17`): `id`, `name`, `weight_bps` (basis points, e.g. `200` = 2%, sum = `10000`), `requires_manual_review`, `daily_cap_micro_bmc`, `weekly_cap_micro_bmc`, `monthly_cap_micro_bmc`, `one_time_only`, `max_per_user_micro_bmc`, `active`.
3. **`reward_allocations`**: `id`, `program_id`, `activity_type`, `allocated_micro_bmc`, `spent_micro_bmc`, `effective_from`, `updated_by`, `updated_at`.
4. **`reward_rules`**: `id`, `activity_type`, `min_quality_score`, `verification_required`, `anti_fraud_checks` (`prevent_self_referral`, `prevent_duplicate_evidence`, `max_daily_actions`).
5. **`reward_events`**: `id`, `user_id` (Firebase `uid`), `activity_type`, `source_module`, `source_record_id`, `idempotency_key` (unique), `event_payload`, `evidence_ref`, `status` (`PENDING_REVIEW` | `VERIFIED` | `REJECTED`), `reviewer_id`, `rejection_reason`, `created_at`, `verified_at`.
6. **`reward_evidence`**: `id`, `event_id`, `user_id`, `evidence_type`, `url_or_hash`, `metadata`, `created_at`.
7. **`reward_scores`**: `id`, `event_id`, `user_id`, `base_weight`, `quality_score`, `verification_score`, `impact_multiplier`, `final_score`, `calculated_micro_bmc`, `created_at`.
8. **`reward_ledger`** (Append-only, immutable): `id`, `user_id`, `activity_type`, `event_id`, `entry_type` (`CREDIT` | `REVERSAL` | `CLAIM_DEBIT`), `amount_micro_bmc` (integer), `status` (`PENDING` | `APPROVED` | `REVERSED`), `reference_id`, `created_at`.
9. **`reward_claims`**: `id`, `user_id`, `wallet_address`, `amount_micro_bmc`, `status` (`PENDING` | `APPROVED` | `PROCESSING` | `PAID` | `FAILED`), `idempotency_key`, `approved_by`, `created_at`, `approved_at`.
10. **`reward_payouts`**: `id`, `claim_id`, `user_id`, `wallet_address`, `amount_micro_bmc`, `network` (`BSC`), `contract_address` (`0x812d9709f0A53982606b823Ee61d5CA216F7F9c0`), `transaction_hash`, `status` (`QUEUED` | `SUBMITTED` | `CONFIRMED` | `FAILED`), `confirmation_count`, `retry_count`, `created_at`, `confirmed_at`.
11. **`reward_admin_logs`** (Append-only): `id`, `admin_id`, `admin_role`, `action`, `target_id`, `previous_value`, `new_value`, `reason`, `created_at`.

*(Note: `reward_referrals` reuses existing `users.referredBy` and `users.claimedReferrals` on `users/{uid}`.)*
