# BAMBOONOMIC — PRODUCTION ROLLBACK PLAN

**Scope:** Immediate recovery for Vercel Application, `firestore.rules`, and Bamboonomic Reward Ledger.

---

## 1. Trigger Criteria for Immediate Rollback
- Unexpected `500`/`503` errors on `/api/bamboonomic/*`, `/api/wallet/*`, or user login.
- Legacy feature blocked by `firestore.rules` (`PERMISSION_DENIED` for legitimate user/admin writes).
- Any suspected balance inconsistency, double credit, or unauthorized access.

---

## 2. Step-by-Step Rollback Procedure

### Step 1 — Instant Vercel Application Rollback (< 1 minute)
1. Open **Vercel Dashboard -> `website-yayasan` -> Deployments**.
2. Locate the last known-good **Production** deployment prior to Bamboonomic rollout.
3. Click **... -> Promote to Production** (instant edge rollback, zero rebuild wait).

### Step 2 — Firestore Rules Rollback (< 1 minute)
1. Open **Firebase Console -> `bamboochain-official` -> Firestore Database -> Rules -> Rules History** (or use the pre-deploy backup file).
2. Select the previous stable ruleset and click **Publish** (or run `npx firebase deploy --only firestore:rules --project bamboochain-official` using the backed-up rules).

### Step 3 — Bamboonomic Activity Freeze & Ledger Remediation
- If specific reward abuse occurred without full rollback:
  - Set `allocated_micro_bmc: 0` on the affected `ACTxx` via `POST /api/bamboonomic/admin-allocations`.
  - Reverse invalid credits via `POST /api/bamboonomic/admin-reverse` (preserves immutable `REVERSAL` ledger & `reward_admin_logs`).
- **Firestore Point-in-Time / Export Restore:** Only if broad data corruption occurred, restore affected collections from the Phase A GCS backup export.

### Step 4 — Post-Rollback Verification
- Verify user login, existing `users/{uid}.bmcBalance`, `walletAddress`, and legacy modules (`Plantation`, `Bambupedia`, `Marketplace`, `Events`).
- Document root cause in an incident postmortem before re-attempting rollout.
