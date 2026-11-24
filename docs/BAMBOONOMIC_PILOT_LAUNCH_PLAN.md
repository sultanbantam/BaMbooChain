# BAMBOONOMIC — CONTROLLED PILOT LAUNCH PLAN (STAGE 1)

**Objective:** Validate Stage 1 Internal Reward Wallet in Production (`bamboochain-official`) with bounded risk before full ecosystem announcement.  
**Hard Guardrails:** Stage 1 internal ledger only (`users/{uid}.bmcBalance` off-chain), `503 ONCHAIN_PAYOUT_DISABLED`, zero automatic conversion, zero BSC on-chain transfers.

---

## 1. Pilot Scope & Duration (7–14 Days)
- **Cohort:** Internal team, 5–10 verified validators/coordinators, and 25–50 invited community members.
- **Budget Cap During Pilot:** Set conservative `INITIAL_PROGRAM_CONFIG` / category `allocated_micro_bmc` caps via `admin-allocations` (e.g., 10% of initial period pool = `100,000 BMC` internal ceiling across all 17 categories).
- **Primary Focus Categories:**
  - Manual-review pilot: `ACT05` (Bambupedia), `ACT06` (Planting/Tracking), `ACT07` (Academy), `ACT15` (Events), `ACT16` (Volunteers).
  - Auto-verified capped pilot: `ACT01` (Onboarding, 1x), `ACT03` (Referral), `ACT08` (WaniPiro), `ACT12`/`ACT13` (Community/Status).

## 2. Daily Pilot Monitoring & Audit Routine
1. **Reviewer Queue Check:** Reviewers inspect all `PENDING_REVIEW` submissions in `BamboonomicAdminPanel` within 24 hours and reject low-quality/duplicate evidence.
2. **Ledger vs Internal Balance Audit:** Verify `reward_ledger` sums (`CREDIT - REVERSAL - CLAIM_DEBIT`), `reward_admin_logs`, and zero negative `bmcBalance` across all pilot users.
3. **Rule Rejection Monitoring:** Check Firebase/Vercel logs for unexpected `PERMISSION_DENIED` or `500` errors on legacy workflows.

## 3. Pilot Exit Criteria (Before Full Stage 1 Launch)
- Zero critical security or balance-integrity incidents.
- Zero legacy feature regressions reported by pilot users/admins.
- All 17 activity categories verified with predictable cap & budget behavior.
- Owner signs off on full Stage 1 public launch (Stage 2 remains disabled until separate governance & Treasury Signer approval).
