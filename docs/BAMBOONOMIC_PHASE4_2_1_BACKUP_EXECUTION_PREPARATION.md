# BAMBOONOMIC — PHASE 4.2.1 PRODUCTION BACKUP EXECUTION PREPARATION

**Branch:** `bamboonomic-phase2`  
**Target Firebase / GCP Project:** `bamboochain-official` (Project Number: `969704302314`)  
**Firestore Database:** `(default)` • Location: `asia-southeast2`  
**Status:** **`BACKUP READY`** *(IAM, APIs, and Google Cloud SDK verified ready; awaiting owner approval to create bucket and execute export)*

---

## 1. Read-Only IAM & API Audit Results (`bamboochain-official`)
Executed via `gcloud projects get-iam-policy bamboochain-official` and `gcloud services list --enabled`:
- **Owner Account (`user:sultanbantam@gmail.com`):** Holds **`roles/owner`** (includes `datastore.databases.export`, `datastore.databases.import`, `storage.buckets.create`, `storage.objects.*`, and `firebaserules.*`).
- **Firestore Service Agent (`service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com`):** Holds **`roles/firestore.serviceAgent`**. *(Recommended: also grant `roles/storage.objectAdmin` on the dedicated backup bucket once created.)*
- **Enabled Services:** `firestore.googleapis.com` and `storage.googleapis.com` are both **ENABLED**.
- **Cloud Storage Buckets:** `0` buckets currently exist (no bucket was created during this preparation phase).

---

## 2. Recommended Bucket & Prepared Commands (DO NOT RUN WITHOUT OWNER APPROVAL)
- **Recommended Unique Bucket Name:** `gs://bamboochain-official-firestore-backups-969704302314`
- **Location:** `asia-southeast2` *(matches Firestore `(default)` database location for zero cross-region egress and optimal export speed)*.

### A. Create Backup Bucket (Wait for Owner Approval)
```powershell
gcloud storage buckets create gs://bamboochain-official-firestore-backups-969704302314 `
  --project=bamboochain-official `
  --location=asia-southeast2 `
  --uniform-bucket-level-access `
  --public-access-prevention
```

### B. Grant Firestore Service Agent Write Access on Bucket
```powershell
gcloud storage buckets add-iam-policy-binding gs://bamboochain-official-firestore-backups-969704302314 `
  --member="serviceAccount:service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com" `
  --role="roles/storage.objectAdmin"
```

### C. Export 6 Prioritized Production Collections
```powershell
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
gcloud firestore export gs://bamboochain-official-firestore-backups-969704302314/pre-bamboonomic-$ts `
  --project=bamboochain-official `
  --collection-ids=users,validations,plantings,community_events,event_registrations,event_attendance
```

### D. Save Active Production `firestore.rules` Snapshot
- Open **Firebase Console -> `bamboochain-official` -> Firestore Database -> Rules**, copy the active ruleset, and save to `backups/firestore.rules.prod.bak` (kept out of git or in secure owner backup).

---

## 3. Verification & Staging Restore Test Procedure
1. **Verify GCS Export Files & Size:**
   ```powershell
   gcloud storage ls --recursive gs://bamboochain-official-firestore-backups-969704302314/pre-bamboonomic-$ts/
   gcloud storage du --summarize gs://bamboochain-official-firestore-backups-969704302314/pre-bamboonomic-$ts/
   ```
   Confirm `pre-bamboonomic-$ts.overall_export_metadata` exists and total size > 0 bytes.
2. **Test Restore Against Staging (`bamboochain-staging`) Only (Optional Verification):**
   Grant `service-939000701036@gcp-sa-firestore.iam.gserviceaccount.com` `roles/storage.objectViewer` on the backup bucket and run `gcloud firestore import gs://bamboochain-official-firestore-backups-969704302314/pre-bamboonomic-$ts --project=bamboochain-staging` *(only if staging test data can be overwritten)*. Never import into Production unless executing an emergency rollback.

---

## 4. Required Owner Actions
1. Approve creation of `gs://bamboochain-official-firestore-backups-969704302314` in `asia-southeast2` (confirm Blaze billing is active).
2. Authorize execution of Steps A–D above and verify the exported GCS metadata & active `firestore.rules` snapshot before proceeding to Phase 4.3 / Production deploy.
