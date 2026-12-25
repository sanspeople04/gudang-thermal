# Panduan Integrasi Shopee Open Platform API v2 — Gudang Thermal

Integrasi ini menarik pesanan Shopee berstatus **`COMPLETED`** ke sistem inventaris Gudang Thermal secara otomatis:
- Anti-duplikasi berdasarkan `order_sn` (tabel `sales.external_order_sn` + unique index).
- Pemetaan SKU Shopee (`model_sku` / `item_sku`) ke `product_units` lokal melalui tabel `shopee_sku_mappings`.
- Mencatat ke pelanggan khusus **`Shopee Marketplace`** dengan harga aktual Shopee dan HPP dari `products.buy_price` lokal.
- Memotong stok secara atomik via RPC `import_shopee_order`.
- Otomatis menerbitkan pasangan dokumen **`INV-SHOPEE-xxxx`** dan **`FKT-SHOPEE-xxxx`** (status `lunas`) beserta file PDF di menu **Arsip**.

---

## Langkah 1: Jalankan Migrasi SQL
1. Buka **Supabase -> SQL Editor -> New query**.
2. Jalankan isi file **`supabase/tahap10_shopee.sql`**.

## Langkah 2: Uji Coba Dulu di Mode Simulasi (`SHOPEE_ENV=mock`)
1. Salin `.env.example` ke `.env.local` (atau tambahkan `SHOPEE_ENV=mock` di `.env.local` dan di Vercel Environment Variables).
2. Pastikan sudah ada minimal 1 produk aktif yang punya stok di menu **Produk**.
3. Buka menu **Shopee** di web:
   - Petakan SKU simulasi **`THM-57X30-DUS`** ke produk lokal Anda.
   - Klik **Sinkronisasi Transaksi Shopee**.
   - Cek hasilnya: stok terpotong, transaksi muncul di **Arsip -> Transaksi**, Invoice & Faktur PDF seri `SHOPEE` muncul di **Arsip -> Dokumen**, dan order dengan SKU `SKU-BELUM-PETA` tercatat di log sebagai peringatan SKU belum dipetakan.
   - Klik **Sinkronisasi Transaksi Shopee** sekali lagi -> pesanan yang sama otomatis dilewati (`DUPLIKAT`).

## Langkah 3: Mendapatkan Kredensial di Shopee Open Platform
1. Daftar akun developer di **https://open.shopee.com/** lalu lengkapi verifikasi profil (Individual / Perusahaan).
2. Masuk ke **Console -> App Management -> Create App**:
   - Pilih tipe aplikasi **ERP System / Seller In House System** (untuk toko sendiri, pilih **Seller In House System** agar proses review jauh lebih cepat).
   - Isi **Redirect URL**:
     - Saat tes lokal: `http://localhost:3000/api/shopee/callback`
     - Saat live Vercel: `https://<domain-vercel-anda>.vercel.app/api/shopee/callback`
3. Setelah aplikasi dibuat, Anda langsung mendapat **Test Partner ID** & **Test Partner Key** (untuk mode `sandbox`).
4. Setelah aplikasi disetujui (*Live Approval*), Anda mendapat **Live Partner ID** & **Live Partner Key** (untuk mode `production`).

## Langkah 4: File & Variabel yang Harus Diisi
Tidak perlu mengubah kode TypeScript apa pun — cukup isi Environment Variables berikut di **`.env.local`** (lokal) dan **Vercel -> Project Settings -> Environment Variables**:

| Variabel | Keterangan |
| :--- | :--- |
| `SHOPEE_ENV` | `mock` -> ganti ke `sandbox` untuk tes -> ganti ke `production` saat live |
| `SHOPEE_PARTNER_ID` | Angka Partner ID dari Shopee Open Platform (Test untuk sandbox / Live untuk production) |
| `SHOPEE_PARTNER_KEY` | Kunci rahasia Partner Key dari Shopee Open Platform |
| `SHOPEE_REDIRECT_URL` | `https://<domain-anda>/api/shopee/callback` (harus sama persis dengan di Shopee Console) |
| `SHOPEE_SHOP_ID` | *(Opsional)* Otomatis terisi ke tabel `shopee_tokens` setelah klik tombol **Hubungkan Toko Shopee** |
| `SHOPEE_ACCESS_TOKEN` | *(Opsional)* Otomatis terisi & di-refresh ke tabel `shopee_tokens` setelah OAuth |
| `SHOPEE_REFRESH_TOKEN` | *(Opsional)* Otomatis terisi & di-refresh ke tabel `shopee_tokens` setelah OAuth |
| `SHOPEE_SYNC_SECRET` | *(Opsional)* Token rahasia acak jika ingin mengaktifkan Cron Job `POST /api/shopee/sync` |

## Langkah 5: Beralih dari `mock` -> `sandbox` -> `production`
1. **Ke Sandbox:**
   - Di Shopee Open Platform Console -> **Sandbox**, buat akun **Test Seller** dan buat pesanan dummy hingga status `COMPLETED`.
   - Set `SHOPEE_ENV=sandbox`, isi `SHOPEE_PARTNER_ID` & `SHOPEE_PARTNER_KEY` (versi Test), set `SHOPEE_REDIRECT_URL`, lalu restart server / redeploy Vercel.
   - Login sebagai **owner** -> buka menu **Shopee** -> klik **Hubungkan Toko Shopee** -> login pakai akun Test Seller -> klik **Confirm Authorization**.
   - Anda akan kembali ke `/shopee` dengan status **Terhubung** dan token tersimpan di tabel `shopee_tokens`.
   - Petakan SKU produk Test Seller -> klik **Sinkronisasi Transaksi Shopee**.
2. **Ke Production (Live):**
   - Setelah aplikasi lolos review di Shopee Open Platform, ganti `SHOPEE_ENV=production` serta isi **Live** `SHOPEE_PARTNER_ID` & `SHOPEE_PARTNER_KEY` dan pastikan `SHOPEE_REDIRECT_URL` mengarah ke domain Vercel produksi.
   - Redeploy Vercel -> login sebagai **owner** -> buka menu **Shopee** -> klik **Hubungkan Toko Shopee** -> otorisasi dengan akun Seller Centre toko asli Anda.
   - Lengkapi pemetaan seluruh SKU aktif toko Shopee Anda di panel **Pemetaan SKU**.
   - *(Opsional Cron Otomatis)* Jadwalkan `POST https://<domain-anda>/api/shopee/sync?days=3` dengan header `Authorization: Bearer <SHOPEE_SYNC_SECRET>` setiap 15-60 menit.
