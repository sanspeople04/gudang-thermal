# Gudang Thermal — Sistem Inventaris, POS & Laporan Keuangan

Aplikasi manajemen gudang, transaksi keluar/masuk, jadwal kirim, invoice & faktur PDF otomatis, kirim WhatsApp (Fonnte), stock opname, kartu stok, dan laporan laba rugi.

## Urutan Pemasangan & Mengosongkan Data (Siap Pakai)

### 1. Jalankan SQL di Supabase SQL Editor
Buka **Supabase -> SQL Editor -> New query**:
1. Jalankan **`supabase/tahap9.sql`** (mengupgrade database yang sudah punya `tahap3` s/d `tahap8`).
   > Jika membuat database Supabase **benar-benar baru dari nol**, jalankan berurutan: `schema_awal.sql` -> `tahap3.sql` -> `tahap4.sql` -> `tahap5.sql` -> `tahap6.sql` -> `tahap7.sql` -> `tahap8.sql` -> `tahap9.sql`.
2. Jalankan **`supabase/reset_data_bersih.sql`** untuk menghapus seluruh data uji coba (laporan, transaksi, dokumen, riwayat stok, jadwal, biaya, produk & pelanggan dummy) sehingga aplikasi mulai bersih dari 0, **tanpa menghapus akun login (`profiles`) dan pengaturan usaha (`business_settings`)**.
3. (Opsional) Hapus file PDF lama di **Supabase -> Storage -> bucket `documents`**.

### 2. Ekstrak Kode
- Ekstrak isi file ZIP ini menimpa folder proyek lokal Anda (agar `assets/fonts/*.ttf`, `app/favicon.ico`, `.env.local`, dan `node_modules` tetap terjaga).
- Hapus 2 file lama yang sudah tidak dipakai jika masih ada di folder proyek Anda:
  - `components/pdf/invoicepdf.tsx`
  - `app/api/laporan/csv/route.ts`

### 3. Jalankan Lokal / Deploy ke Vercel
```bash
npm install
npm run dev
```
Untuk deploy produksi, commit & push ke GitHub (Vercel akan build otomatis).
