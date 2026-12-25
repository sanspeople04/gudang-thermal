# Gudang Thermal — Sistem Inventaris, POS, Integrasi Shopee & Laporan Keuangan

Aplikasi manajemen gudang, transaksi keluar/masuk, jadwal kirim, integrasi Shopee Open Platform API v2, invoice & faktur PDF otomatis, kirim WhatsApp (Fonnte), stock opname, kartu stok, dan laporan laba rugi.

## Urutan Pemasangan & Mengosongkan Data (Siap Pakai)

### 1. Jalankan SQL di Supabase SQL Editor
Buka **Supabase -> SQL Editor -> New query**:
1. Jika belum menjalankan `tahap9.sql`, jalankan `ALTER TYPE stock_reason ADD VALUE IF NOT EXISTS 'opname';` dulu lalu jalankan **`supabase/tahap9.sql`**.
2. Jalankan **`supabase/tahap10_shopee.sql`** untuk memasang tabel & fungsi integrasi Shopee.
3. *(Opsional jika ingin mengosongkan data uji coba)* Jalankan **`supabase/reset_data_bersih.sql`**.
4. *(Jika membuat database benar-benar baru dari nol)* Jalankan berurutan: `schema_awal.sql` -> `tahap3.sql` -> ... -> `tahap9.sql` -> `tahap10_shopee.sql`.

### 2. Konfigurasi Environment
Lihat file **`.env.example`** untuk daftar lengkap variabel Supabase, Fonnte, dan Shopee (`SHOPEE_ENV=mock` aktif secara bawaan agar langsung bisa simulasi).
Panduan lengkap pendaftaran & pemasangan API Shopee tersedia di **`SHOPEE_INTEGRATION.md`**.

### 3. Jalankan Lokal / Deploy ke Vercel
```bash
npm install
npm run build
npm run dev
```
