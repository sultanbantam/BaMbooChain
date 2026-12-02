# BAMBOONOMIC — REFERRAL RECONCILIATION

## 1. Existing Referral Pathway Audit
- Legacy `AuthContext.jsx` credits `+0.5` BMC on login using `users.claimedReferrals` and a `localStorage` (`demo_pending_referrals`) fallback.
- Historical records in `users.claimedReferrals` and `users.transactions` are preserved untouched.

## 2. Server-Side Reconciliation (`reconcileReferral`)
- Implemented in `api/bamboonomic/_engine.js` (`POST /api/bamboonomic/reconcile-referral`).
- Ignores `localStorage` completely.
- Checks `users/{referrer}.claimedReferrals` first: if `referredUserId` was already credited by the legacy flow, returns `{ alreadyCredited: true, source: 'LEGACY_CLAIMED_REFERRALS' }` without double-crediting.
- Blocks self-referrals (`referrerUserId === referredUserId`) and circular referrals (`A -> B` and `B -> A`).
