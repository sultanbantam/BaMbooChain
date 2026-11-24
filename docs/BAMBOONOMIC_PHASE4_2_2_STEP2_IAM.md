# BAMBOONOMIC — PHASE 4.2.2 STEP 2: CONFIGURE FIRESTORE BACKUP SERVICE AGENT

**Branch:** `bamboonomic-phase2`  
**Target Bucket:** `gs://bamboochain-official-firestore-backups-969704302314`  
**Firestore Service Agent:** `service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com`  
**Status:** **`STEP 2 BLOCKED — BUCKET NOT FOUND (404) & BILLING DISABLED`**

---

## 1. Current Verification Results
- **Billing Status (`gcloud billing projects describe bamboochain-official`):**
  ```json
  {
    "billingAccountName": "",
    "billingEnabled": false
  }
  ```
- **Bucket Status (`gcloud storage buckets describe gs://bamboochain-official-firestore-backups-969704302314`):**
  `ERROR: (gcloud.storage.buckets.describe) gs://bamboochain-official-firestore-backups-969704302314 not found: 404.`
- **Bucket IAM Policy (`gcloud storage buckets get-iam-policy`):**
  `ERROR: (gcloud.storage.buckets.get-iam-policy) gs://bamboochain-official-firestore-backups-969704302314 not found: 404.`
- **Firestore Service Agent Identity:** Confirmed on `bamboochain-official` project IAM policy as `service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com` (`roles/firestore.serviceAgent`).

---

## 2. Google Cloud Official IAM Requirements (Bucket-Scoped, Least Privilege)
Per official Google Cloud Firestore export/import documentation:
- The project's Firestore Service Agent (`service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com`) must have storage access **strictly on the target backup bucket** (do NOT grant project-wide storage roles).
- **Recommended Bucket-Level Role:** `roles/storage.admin` (or `roles/storage.objectAdmin` for object-only read/write) scoped exclusively to `gs://bamboochain-official-firestore-backups-969704302314`.

### Prepared Command (Run ONLY After Billing Enabled & Step 1 Bucket Created)
```powershell
gcloud storage buckets add-iam-policy-binding gs://bamboochain-official-firestore-backups-969704302314 `
  --member="serviceAccount:service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com" `
  --role="roles/storage.admin"

# Verify binding on bucket only:
gcloud storage buckets get-iam-policy gs://bamboochain-official-firestore-backups-969704302314
```

---

## 3. Safety Confirmation & Required Owner Actions
- No project-wide IAM roles were added, no bucket IAM bindings were modified, no export was executed, and no Production data or rules were touched.
- **To Unblock Step 1 & Step 2:**
  1. Enable Cloud Billing (upgrade `bamboochain-official` to Firebase **Blaze** plan).
  2. Re-run Step 1 to create `gs://bamboochain-official-firestore-backups-969704302314` in `asia-southeast2`.
  3. Re-run Step 2 to apply and verify the bucket-scoped IAM binding for `service-969704302314@gcp-sa-firestore.iam.gserviceaccount.com`.
