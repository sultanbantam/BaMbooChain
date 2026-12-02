# BAMBOONOMIC PHASE 2.2 — SERVER MIGRATION ARCHITECTURE

## Implemented Server-Side Endpoints (`api/bamboonomic/[action].js` & `_engine.js`)
1. `POST /api/bamboonomic/balance-spend` (`executeSpend`)
2. `POST /api/bamboonomic/balance-stake` (`executeStake` — supports Validator staking & KoDiBa tiers)
3. `POST /api/bamboonomic/balance-gift` (`executeGift` — atomic sender debit + receiver credit)
4. `POST /api/bamboonomic/balance-mission` (`executeDailyMission` — server-side WIB date & reward table)
5. `POST /api/bamboonomic/balance-knowledge-reward` (`executeKnowledgeReward` — Reviewer/Admin role-gated)

All 5 operations:
- Verify Firebase ID Token via `admin.auth().verifyIdToken`.
- Resolve `userId` strictly from the verified token (`actor.uid`).
- Use integer micro-BMC (`toMicroBmc`) inside `store.runTransaction`.
- Enforce idempotency keys via `reward_ledger.reference_id`.
- Preserve existing `users.transactions` and historical `users.bmcBalance`.
