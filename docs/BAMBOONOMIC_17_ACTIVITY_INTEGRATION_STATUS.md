# BAMBOONOMIC — 17 ACTIVITY INTEGRATION STATUS

| ID | Activity | Weight | Source Module | Event Trigger | Verification | Status |
|---|---|---|---|---|---|---|
| ACT01 | Registration & wallet onboarding | 2% | `AuthContext.jsx` | Verified Firebase profile | Email/Auth verified | Ready (Adapter ready; server trigger pending) |
| ACT02 | Android ecosystem activation | 2% | `id.bamboochain.app` | Authenticated in-app action | Firebase UID + app link (no Play rating/install incentives) | Designed |
| ACT03 | Referral | 8% | `AuthContext.jsx` / `ProfilePage.jsx` | `reconcileReferral` | Server-side anti-self/circular/legacy check | Implemented (API + Engine) |
| ACT04 | KoDiBa membership | 5% | `KoDiBaPage.jsx` | Membership verified | Admin/Validator review | Designed |
| ACT05 | Bamboo database contribution | 6% | `BambupediaContext.jsx` (`addTaxonomy`), `knowledgeService.js` | `submitBamboonomicEvent` | Reviewer/Admin approval | Integrated (Client hook + API) |
| ACT06 | Bamboo planting, maintenance & harvesting | 15% | `BambupediaContext.jsx` (`addPlanting`) | `submitBamboonomicEvent` | Coordinator/Validator approval | Integrated (Client hook + API) |
| ACT07 | Articles, learning & Academy | 8% | `AcademyPage.jsx` | Article/course completion | Validator approval | Designed |
| ACT08 | WaniPiro valuation | 3% | `WanipiroPage.jsx` | Completed valuation | Daily/weekly cap | Designed |
| ACT09 | bambuNUSA marketplace | 10% | `MarketplaceContext.jsx` | Completed verified order | Order settlement check | Designed |
| ACT10 | Partnership & collaboration | 12% | `PartnersPage.jsx` | Verified partner assignment | Admin review | Designed |
| ACT11 | Job vacancy & product listings | 3% | `CareersPage.jsx` | Approved listing | Admin review | Designed |
| ACT12 | Social engagement (subscribe/like/comment/gift) | 4% | `SocialInteractions.jsx` | Engagement action | Strict daily/monthly caps & anti-self-engagement | Engine rules implemented |
| ACT13 | User status & platform interactions | 3% | `ProfilePage.jsx` | Non-empty status | Frequency & quality limits | Engine rules implemented |
| ACT14 | Plantation potential land data | 7% | `PlantationPage.jsx` | Land submission | Validator review | Designed |
| ACT15 | Events creation & participation | 5% | `EventOrganizerPage.jsx`, `EventsPage.jsx` | Completed event/attendance | Coordinator verification | Designed |
| ACT16 | Volunteer activities | 4% | `VolunteersPage.jsx` | Completed task hours | Coordinator verification | Designed |
| ACT17 | Bamboo architectural designs | 3% | `BuildPage.jsx` | Design submission | Expert review | Designed |
