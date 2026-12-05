# BAMBOONOMIC — PHASE 4.2 PRODUCTION BACKUP & RECOVERY REPORT

**Branch:** `bamboonomic-phase2`  
**Target Firebase Project:** `bamboochain-official` (`969704302314`)  
**Status:** **`BACKUP BLOCKED`** *(Google Cloud SDK `gcloud` / `gsutil` not installed locally; no GCS backup file created or verified)*

---

## 1. CLI & Access Audit
- **`gcloud` CLI:** **NOT INSTALLED** (`Get-Command gcloud` returned empty).
- **`gsutil` CLI:** **NOT INSTALLED** (`Get-Command gsutil` returned empty).
- **Firebase CLI (`npx firebase login:list`):** **Authenticated** as `sultanbantam@gmail.com`.
- **Firebase Projects (`npx firebase projects:list`):** Access confirmed to both `bamboochain-official` (`969704302314`) and `bamboochain-staging` (`939000701036`).

---

## 2. Backup Execution Status (GCS & Active `firestore.rules`)
- **GCS Backup Timestamp:** Not executed (blocked by missing `gcloud` / `gsutil`).
- **GCS Backup Location:** Pending owner bucket creation (recommended: `gs://bamboochain-official-backups/pre-bamboonomic-YYYYMMDD-HHMMSS/`).
- **Backup Size:** N/A (not yet generated).
- **Active Production `firestore.rules` Snapshot:** Not yet exported locally (`gcloud` / Firebase Console Rules History export required before deploying new rules).
- **Zero Production Changes:** Confirmed no writes, deletes, deploys, Custom Claims changes, or balance migrations were executed on `bamboochain-official`.

---

## 3. Exact Owner Commands to Execute Backup (`bamboochain-official`)
1. **Install Google Cloud SDK (`gcloud` + `gsutil`)** and authenticate:
   ```bash
   gcloud auth login
   gcloud config set project bamboochain-official
   ```
2. **Create Dedicated Backup Bucket (if not already created; requires Blaze plan):**
   ```bash
   gcloud storage buckets create gs://bamboochain-official-backups --location=asia-southeast2 --uniform-bucket-level-access
   ```
3. **Export Prioritized Firestore Collections:**
   ```bash
   gcloud firestore export gs://bamboochain-official-backups/pre-bamboonomic-$(date +%Y%m%d-%H%M%S) \
     --collection-ids=users,validations,plantings,community_events,event_registrations,event_attendance
   ```
4. **Save Active `firestore.rules`:**
   - Open **Firebase Console -> `bamboochain-official` -> Firestore Database -> Rules**, copy/export the currently published rules into a local backup file (e.g., `backups/firestore.rules.prod.bak`) before deploying `firestore.rules`.

---

## 4. Restore & Integrity Verification Procedure
1. **Verify GCS Backup Integrity:**
   ```bash
   gcloud storage ls --recursive gs://bamboochain-official-backups/pre-bamboonomic-<TIMESTAMP>/
   gcloud storage du --summarize gs://bamboochain-official-backups/pre-bamboonomic-<TIMESTAMP>/
   ```
   Confirm `overall_export_metadata` exists and total byte size is non-zero.
2. **Test Restore in Isolated Project First (Recommended):**
   Import into `bamboochain-staging` (or a temporary staging database) before touching Production to confirm document counts match Production.
3. **Production Restore (Emergency Only):**
   ```bash
   gcloud firestore import gs://bamboochain-official-backups/pre-bamboonomic-<TIMESTAMP> \
     --collection-ids=users,validations,plantings,community_events,event_registrations,event_attendance
   ```
4. **Rules Restore:** Republish the backed-up `firestore.rules` via Firebase Console Rules History or `npx firebase deploy --only firestore:rules --project bamboochain-official`.
