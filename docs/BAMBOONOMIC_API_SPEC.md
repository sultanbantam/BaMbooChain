# BAMBOONOMIC — API SPECIFICATION (PHASE 1)

Base Path: `/api/bamboonomic/*` (Vercel Serverless Functions using `api/_utils/firebaseAdmin.js` + Firebase ID Token / JWT verification).

## User Endpoints (Authenticated)

- `GET /api/bamboonomic/summary` — Returns user's approved, pending, claimable, and paid BMC totals (computed from `reward_ledger` and `reward_claims`), plus contribution score.
- `GET /api/bamboonomic/activities` — Lists the 17 activity categories (`ACT01`–`ACT17`), user's `reward_events`, verification status, and earned BMC per activity.
- `GET /api/bamboonomic/ledger` — Paginated `reward_ledger` entries for the authenticated user.
- `GET /api/bamboonomic/claims` — Lists user's `reward_claims` and linked `reward_payouts` (including `transaction_hash`).
- `POST /api/bamboonomic/events` — Submits a contribution event (`activity_type`, `source_module`, `source_record_id`, `evidence_ref`). Enforces `idempotency_key` uniqueness and anti-fraud rules.
- `POST /api/bamboonomic/claim` — Requests a claim for approved claimable balance. Validates minimum claim threshold, wallet association, and idempotency key inside a Firestore transaction.
- `GET /api/bamboonomic/claim/:id` — Returns claim and payout confirmation details (owner or admin only).

## Admin & Governance Endpoints (Role-Protected)

- `GET /api/bamboonomic/admin/overview` — Program budget, spent/remaining allocation, pending reviews, failed payouts.
- `GET /api/bamboonomic/admin/activities` — Volume, verification status, and allocation across `ACT01`–`ACT17`.
- `GET /api/bamboonomic/admin/allocations` — Current weights and budgets.
- `POST /api/bamboonomic/admin/allocations` — (**Reward Manager / Admin only**) Updates future weights/budgets and writes to `reward_admin_logs`.
- `POST /api/bamboonomic/admin/verify` — (**Reviewer / Reward Manager / Admin**) Approves or rejects `reward_events` with reason; on approval, runs scoring + budget check and writes `reward_ledger`.
- `POST /api/bamboonomic/admin/approve` — (**Reward Manager / Treasury / Admin**) Approves a pending `reward_claims` record and queues `reward_payouts`.
- `POST /api/bamboonomic/admin/reverse` — (**Reward Manager / Admin**) Creates a `REVERSAL` entry in `reward_ledger` (never deletes records).
- `GET /api/bamboonomic/admin/audit` — Returns `reward_admin_logs`.
