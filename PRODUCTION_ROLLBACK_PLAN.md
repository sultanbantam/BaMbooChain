# Production Rollback Plan — BaMbooChain Payment Engine

Dokumen ini mendefinisikan prosedur rollback terpisah per komponen (API/Frontend, Konfigurasi Runtime, Firestore Rules, dan Katalog Firestore) secara non-destruktif.

> [!IMPORTANT]
> **Rollback kode aplikasi (Vercel) TIDAK otomatis mengembalikan `firestore.rules` atau data katalog di Firestore.** Setiap komponen memiliki langkah rollback independen yang harus dijalankan sesuai sumber insiden.

---

## 1. Emergency Payment Kill-Switch (Menonaktifkan Checkout DOKU)

1. Di Vercel Project Settings (`Production` Environment Variables), set `DOKU_ENABLED_CHANNELS=""` (string kosong) atau hapus nilainya.
2. **Catatan Penting:** Perubahan environment variable pada Vercel **memerlukan deployment ulang** (redeploy) atau mekanisme runtime reload agar berlaku pada Serverless Functions (~30–60 detik).
3. Setelah aktif, `_doku-client.js` bersifat **fail-closed**: seluruh checkout DOKU baru ditolak dengan `503 DOKU_NO_CHANNELS_ENABLED`, sementara **Midtrans, BMC, KoDiBa, dan modul gratis tetap berjalan normal**.
4. *(Jika membutuhkan penghentian lebih cepat tanpa menunggu build env, gunakan Langkah 2 — Promote to Production ke deployment sebelumnya.)*

---

## 2. Rollback Kode Aplikasi (Vercel Deployment)

1. **Sebelum Deploy Go-Live:** Catat URL/ID deployment Vercel Production yang sedang stabil.
2. **Prosedur Rollback:**
   - Buka **Vercel Dashboard -> Deployments -> Production**, pilih deployment stabil sebelumnya, lalu klik **Promote to Production** *(hampir instan, tanpa build ulang)*.
   - Alternatif CLI: `vercel rollback <previous-deployment-url> --yes`.
3. **Verifikasi:** Pastikan halaman utama, login, BMC, KoDiBa, dan Midtrans Marketplace merespons HTTP `200`.

---

## 3. Rollback Firestore Security Rules (`bamboochain-official`)

*(Independen dari rollback Vercel — wajib dijalankan terpisah bila insiden berasal dari rules.)*
1. **Sebelum Deploy Rules Baru:** Simpan salinan rules Production aktif saat ini dari **Firebase Console -> `bamboochain-official` -> Firestore Database -> Rules**.
2. **Prosedur Rollback:**
   - **Firebase Console:** Buka **Firestore Database -> Rules -> Version History**, pilih versi sebelum Go-Live, lalu klik **Publish**.
   - **CLI:** Pulihkan isi file backup ke `firestore.rules` dan jalankan `firebase deploy --only firestore:rules --project bamboochain-official`.
3. **Catatan Keamanan:** Jangan pernah membuka `allow write: if true;` saat rollback.

---

## 4. Rollback Katalog Production (`payment_products` & `ETkLTAtROgItmo4YBSwI`)

*(Independen dari rollback Vercel & Rules — gunakan pendekatan non-destruktif agar audit trail `payment_orders` tetap utuh.)*
1. Nonaktifkan produk di `payment_products` dengan mengubah `isActive: false` dan `checkoutEnabled: false` pada dokumen terkait di `bamboochain-official` (jangan menghapus dokumen).
2. Untuk `marketplace_products/ETkLTAtROgItmo4YBSwI`, kembalikan `stock` atau `merchantType` hanya sesuai instruksi Owner; **40 produk merchant lainnya tidak tersentuh**.

---

## 5. Urutan Rollback Terpadu (Jika Terjadi Insiden Menyeluruh)

1. **Langkah 1 (Tercepat):** Promote deployment Vercel sebelumnya ke Production (atau aktifkan kill-switch `DOKU_ENABLED_CHANNELS=""` + redeploy).
2. **Langkah 2:** Nonaktifkan `isActive: false` / `checkoutEnabled: false` pada `payment_products` yang terdampak.
3. **Langkah 3:** Publish ulang versi `firestore.rules` sebelumnya di Firebase Console `bamboochain-official` jika ada isu akses.
4. **Langkah 4:** Jalankan pemeriksaan regresi pada Midtrans, BMC, KoDiBa, dan modul gratis.
