# BAMBOONOMIC — FIRESTORE RULES COMPATIBILITY REPORT

**Status:** `firestore.rules` created and aligned with all ~60+ collections discovered in `src/`. **Not deployed** pending owner review and staging verification.

## Collection-by-Collection Compatibility

| Collection(s) | Existing Client Operation | Proposed Rule Behavior | Compatible? |
|---|---|---|---|
| `users/{userId}` | Read profiles; update bio/status/phone/avatar | Owner can update non-financial fields; direct client writes to `bmcBalance`, `stakedBalance`, `isAdmin`, `role`, `bamboonomicRole`, `kycStatus`, `claimedReferrals`, `verifiedExternalWallet`, `externalWalletVerifiedBySignature`, `custodialVerified` are **blocked** (Cloud Functions / Admin SDK only). | Yes (preserves `AuthContext` profile updates; note: client-side `completeDailyMission` / `spendBmc` / `stakeBmc` should be migrated to Cloud Functions before deploying strict `bmcBalance` lock) |
| `reward_*`, `reward_conversion_*` | Bamboonomic engine | Owner/Admin read; `allow write: if false;` (Admin SDK only). | Yes |
| `plantings`, `maintenances`, `harvests`, `utilizations`, `cultivations`, `taxonomies` | Bambupedia Tracker & AI | Signed-in read; owner create/update (`userId == request.auth.uid`). | Yes |
| `knowledge_items` | Knowledge Library & BambuBot RAG | Public read; signed-in create; server admin update/delete. | Yes |
| `boomboom_*` | BoomBoom Ride/Driver/Operator | Preserved signed-in read/create/update (public read for drivers/operators). | Yes |
| `academy_courses`, `articles`, `validations`, `airdrop_claims` | Academy & Validator Consensus | Public read on courses/articles; `validations` create by signed-in, update by server admin/Cloud Functions. | Yes |
| `marketplace_*`, `dao_*`, `statuses`, `status_interactions`, `direct_messages`, `page_*`, `comment_*` | Marketplace, DAO, Social | Preserved public/signed-in read & signed-in engagement writes. | Yes |
| `projects`, `plantations`, `bamboo_partners`, `partner_applications`, `location_proposals`, `career_*`, `volunteer_applications`, `community_events`, `event_*`, `uganda_*`, `wanipiro_public_history` | Ecosystem Modules | Preserved existing read/create/update patterns. | Yes |

> **Important Pre-Deployment Note:** Currently `AuthContext.jsx` (`spendBmc`, `stakeBmc`, `joinKodibaTier`, `completeDailyMission`, `giftBmc`) and `knowledgeService.js` still perform some direct client `updateDoc` calls on `users/{uid}.bmcBalance`. Deploying the strict `bmcBalance` lock in `firestore.rules` before moving those remaining legacy actions to Cloud Functions will block those client-side mutations. Deploy to staging first to verify!
