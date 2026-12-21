-- =====================================================================
-- RESET DATA BERSIH (SIAP PAKAI PRODUKSI)
-- Jalankan SEKALI di Supabase SQL Editor SETELAH tahap9.sql.
--
-- YANG DIHAPUS (kembali 0 / kosong):
--   - Semua transaksi penjualan & sampel (sales, sale_items)
--   - Semua dokumen invoice/faktur & log WA (documents, wa_logs)
--   - Semua riwayat pergerakan stok (stock_movements)
--   - Semua jadwal kirim (scheduled_orders, scheduled_order_items)
--   - Semua biaya operasional (expenses)
--   - Semua pelanggan & diskon khusus (customers, customer_product_discounts)
--   - Semua produk & satuan dummy (products, product_units)
--   - Nomor urut dokumen direset ke 0 (JAGAT & SPPG mulai dari 0001 lagi)
--
-- YANG DIPERTAHANKAN (AMAN):
--   - Akun login & role (auth.users, profiles) -> tidak perlu buat akun ulang!
--   - Pengaturan usaha (business_settings) -> bisa langsung diedit di menu Pengaturan.
-- =====================================================================

BEGIN;

-- 1. Hapus semua data transaksi, dokumen, riwayat stok, jadwal, dan biaya
TRUNCATE TABLE
    wa_logs,
    documents,
    stock_movements,
    sale_items,
    scheduled_order_items,
    scheduled_orders,
    sales,
    expenses,
    document_sequences
RESTART IDENTITY CASCADE;

-- 2. Hapus semua master dummy (pelanggan, diskon, produk, satuan)
--    CATATAN: Jika Anda ingin MEMPERTAHANKAN daftar produk & pelanggan asli dan
--    HANYA menghapus laporan/transaksi, beri komentar (--) pada 5 baris di bawah
--    dan jalankan UPDATE products SET current_stock = 0; sebagai gantinya.
TRUNCATE TABLE
    customer_product_discounts,
    product_units,
    products,
    customers
RESTART IDENTITY CASCADE;

-- 3. Reset penghitung seri dokumen ke awal (mulai dari 0001)
DELETE FROM doc_series_list;
INSERT INTO doc_series_list (name, last_number, epoch)
VALUES ('JAGAT', 0, 1), ('SPPG', 0, 1);

COMMIT;

-- Selesai! Opsional: hapus juga file PDF uji coba di Supabase Storage -> bucket "documents" secara manual lewat menu Storage.
