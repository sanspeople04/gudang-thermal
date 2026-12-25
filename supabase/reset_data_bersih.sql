-- =====================================================================
-- RESET DATA BERSIH (SIAP PAKAI PRODUKSI)
-- Jalankan SEKALI di Supabase SQL Editor SETELAH tahap9.sql / tahap10_shopee.sql.
--
-- YANG DIHAPUS (kembali 0 / kosong):
--   - Semua transaksi penjualan & sampel (sales, sale_items)
--   - Semua dokumen invoice/faktur & log WA (documents, wa_logs)
--   - Semua riwayat pergerakan stok (stock_movements)
--   - Semua jadwal kirim (scheduled_orders, scheduled_order_items)
--   - Semua biaya operasional (expenses)
--   - Semua pelanggan & diskon khusus (customers, customer_product_discounts)
--   - Semua produk & satuan dummy (products, product_units)
--   - Log sinkronisasi & mapping SKU dummy Shopee (jika tahap10 sudah dijalankan)
--   - Nomor urut dokumen direset ke 0 (JAGAT, SPPG, SHOPEE mulai dari 0001)
--
-- YANG DIPERTAHANKAN (AMAN):
--   - Akun login & role (auth.users, profiles)
--   - Pengaturan usaha (business_settings)
--   - Token OAuth Shopee (shopee_tokens) jika sudah dihubungkan
-- =====================================================================

BEGIN;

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

DO $$
BEGIN
    IF to_regclass('public.shopee_sync_logs') IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE public.shopee_sync_logs RESTART IDENTITY CASCADE';
    END IF;
    IF to_regclass('public.shopee_sku_mappings') IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE public.shopee_sku_mappings RESTART IDENTITY CASCADE';
    END IF;
END $$;

TRUNCATE TABLE
    customer_product_discounts,
    product_units,
    products,
    customers
RESTART IDENTITY CASCADE;

DELETE FROM doc_series_list;
INSERT INTO doc_series_list (name, last_number, epoch)
VALUES ('JAGAT', 0, 1), ('SPPG', 0, 1), ('SHOPEE', 0, 1);

COMMIT;
