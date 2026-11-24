# BAMBOONOMIC — PHASE 4.2.2 STEP 3: FIRESTORE PRODUCTION EXPORT

**Branch:** `bamboonomic-phase2`  
**Target Project:** `bamboochain-official` (`969704302314`) • Database: `(default)` (`asia-southeast2`)  
**Target Bucket:** `gs://bamboochain-official-firestore-backups-969704302314`  
**Prioritized Collections:** `users`, `validations`, `plantings`, `community_events`, `event_registrations`, `event_attendance`  
**Status:** **`EXPORT BLOCKED — BILLING DISABLED & BUCKET NOT FOUND (404)`**

---

## 1. Pre-Export Verification Results
- **Billing Status (`gcloud billing projects describe bamboochain-official`):**
  ```json
  {
    "billingAccountName": "",
    "billingEnabled": false
  }
  ```
- **Bucket Status (`gcloud storage buckets describe gs://bamboochain-official-firestore-backups-969704302314`):** `404 not found`.
- **Bucket IAM Policy (`gcloud storage buckets get-iam-policy`):** `404 not found`.
- **Active Firestore Operations (`gcloud firestore operations list`):** `[]` (none running).

---

## 2. Export Execution Status
- **Export Executed:** **No** (halted before running `gcloud firestore export` because billing is disabled and target bucket `gs://bamboochain-official-firestore-backups-969704302314` does not exist).
- **Operation ID:** N/A
- **Production Data Modified:** None.

---

## 3. Prepared Export Command (Run ONLY After Billing Enabled, Step 1 & Step 2 Complete)
```powershell
$utcTs = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmssZ")
gcloud firestore export gs://bamboochain-official-firestore-backups-969704302314/pre-bamboonomic-$utcTs `
  --project=bamboochain-official `
  --collection-ids=users,validations,plantings,community_events,event_registrations,event_attendance
```

## 4. Required Owner Actions to Unblock Export
1. Link an active Cloud Billing account (upgrade `bamboochain-official` to **Blaze** plan).
2. Complete Step 1 (create `gs://bamboochain-official-firestore-backups-969704302314` in `asia-southeast2`).
3. Complete Step 2 (bind `roles/storage.admin` on the bucket for `service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com`).
4. Re-run Step 3 to execute `gcloud firestore export` and record the Operation ID.
