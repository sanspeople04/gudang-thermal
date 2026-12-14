-- =====================================================================
-- TAHAP 7: penomoran invoice dan faktur dengan dua seri: JAGAT dan SPPG
--   Contoh: INV-JAGAT-0054, FKT-JAGAT-0054, INV-SPPG-0012, FKT-SPPG-0012
--   - Seri dipilih pada setiap penjualan (Stok Keluar dan Proses Jadwal).
--   - Invoice dan faktur dari satu penjualan memakai NOMOR URUT YANG SAMA.
--   - Nomor urut terus berjalan (tidak kembali ke 0001 tiap bulan) per seri.
--   - Owner dapat mengatur "nomor berikutnya" tiap seri (mis. melanjutkan dari 0054).
--   Dokumen lama (format INV/2026/10/0001) tidak berubah.
-- Syarat: tahap3 sampai tahap6 SUDAH dijalankan. Aman dijalankan ulang.
-- Jalankan di Supabase SQL Editor (tab New query yang kosong), LALU pasang zip kode.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Seri dokumen dan penghitungnya
-- ---------------------------------------------------------------------
DO $$
BEGIN
    CREATE TYPE doc_series AS ENUM ('jagat', 'sppg');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS series doc_series;

CREATE TABLE IF NOT EXISTS doc_series_counters (
    series doc_series PRIMARY KEY,
    last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)   -- nomor terakhir yang sudah dipakai
);

INSERT INTO doc_series_counters (series) VALUES ('jagat'), ('sppg') ON CONFLICT (series) DO NOTHING;

ALTER TABLE doc_series_counters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS doc_series_select ON doc_series_counters;
CREATE POLICY doc_series_select ON doc_series_counters FOR SELECT TO authenticated USING (true);
-- perubahan hanya lewat fungsi create_sale dan set_series_next_number

-- ---------------------------------------------------------------------
-- 2. Hapus versi lama (tanpa parameter seri) agar tidak ada dua versi fungsi
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.process_scheduled_order(UUID, channel_type, TEXT, document_type);   -- versi tahap 4
DROP FUNCTION IF EXISTS public.process_scheduled_order(UUID, channel_type, TEXT);
DROP FUNCTION IF EXISTS public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, document_type);   -- versi tahap 4
DROP FUNCTION IF EXISTS public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB);

-- ---------------------------------------------------------------------
-- 3. create_sale: penjualan membuat invoice dan faktur dengan nomor seri yang dipilih
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sale(
    p_customer_id UUID,
    p_jenis transaction_type,
    p_saluran channel_type,
    p_catatan TEXT,
    p_items JSONB,                           -- [{"product_unit_id": "...", "qty": 2}, ...]
    p_series doc_series DEFAULT 'jagat'      -- seri nomor dokumen (hanya dipakai untuk penjualan)
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_sale_id UUID;
    v_total INTEGER := 0;
    v_item RECORD;
    v_unit RECORD;
    v_price INTEGER;
    v_disc INTEGER;
    v_sub INTEGER;
    v_base INTEGER;
    v_stock INTEGER;
    v_buy INTEGER;
    v_active BOOLEAN;
    v_date DATE := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    v_no INTEGER;
    v_nomor TEXT;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;
    IF p_jenis = 'penjualan' AND p_saluran IS NULL THEN
        RAISE EXCEPTION 'Saluran wajib diisi untuk penjualan';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Minimal 1 produk';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id) THEN
        RAISE EXCEPTION 'Pelanggan tidak ditemukan';
    END IF;

    INSERT INTO sales (customer_id, jenis_transaksi, saluran, catatan_saluran, total_amount, created_by)
    VALUES (
        p_customer_id,
        p_jenis,
        CASE WHEN p_jenis = 'sampel' THEN NULL ELSE p_saluran END,
        NULLIF(trim(p_catatan), ''),
        0,
        auth.uid()
    )
    RETURNING id INTO v_sale_id;

    FOR v_item IN
        SELECT (e->>'product_unit_id')::uuid AS unit_id, (e->>'qty')::int AS qty
          FROM jsonb_array_elements(p_items) AS e
    LOOP
        IF v_item.qty IS NULL OR v_item.qty < 1 THEN
            RAISE EXCEPTION 'Jumlah minimal 1';
        END IF;

        SELECT pu.id, pu.product_id, pu.base_qty_multiplier, pu.sell_price, p.name
          INTO v_unit
          FROM product_units pu JOIN products p ON p.id = pu.product_id
         WHERE pu.id = v_item.unit_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk atau satuan tidak ditemukan';
        END IF;

        v_base := v_item.qty * v_unit.base_qty_multiplier;

        SELECT current_stock, buy_price, is_active INTO v_stock, v_buy, v_active
          FROM products WHERE id = v_unit.product_id FOR UPDATE;
        IF NOT v_active THEN
            RAISE EXCEPTION 'Produk "%" sudah dinonaktifkan', v_unit.name;
        END IF;
        IF v_stock < v_base THEN
            RAISE EXCEPTION 'Stok "%" tidak cukup: sisa %, diminta %', v_unit.name, v_stock, v_base;
        END IF;

        IF p_jenis = 'sampel' THEN
            v_price := 0;
            v_disc := 0;
        ELSE
            v_price := v_unit.sell_price;
            SELECT COALESCE(MAX(discount_amount), 0) INTO v_disc
              FROM customer_product_discounts
             WHERE customer_id = p_customer_id AND product_unit_id = v_unit.id;
            v_disc := LEAST(v_disc, v_price);
        END IF;

        v_sub := (v_price - v_disc) * v_item.qty;

        INSERT INTO sale_items (sale_id, product_unit_id, qty, qty_base, unit_price, discount_unit, subtotal, cost_total)
        VALUES (v_sale_id, v_unit.id, v_item.qty, v_base, v_price, v_disc, v_sub, v_base * v_buy);

        INSERT INTO stock_movements (product_id, reason, qty_change, unit_cost, sale_id, created_by)
        VALUES (v_unit.product_id, p_jenis::text::stock_reason, -v_base, v_buy, v_sale_id, auth.uid());

        v_total := v_total + v_sub;
    END LOOP;

    UPDATE sales SET total_amount = v_total WHERE id = v_sale_id;

    -- penjualan: invoice dan faktur memakai nomor urut yang sama pada seri yang dipilih
    IF p_jenis = 'penjualan' THEN
        UPDATE doc_series_counters SET last_number = last_number + 1
         WHERE series = p_series
        RETURNING last_number INTO v_no;
        IF v_no IS NULL THEN
            RAISE EXCEPTION 'Seri dokumen tidak ditemukan';
        END IF;
        v_nomor := repeat('0', GREATEST(4 - length(v_no::text), 0)) || v_no::text;   -- 54 -> 0054, 12345 -> 12345

        INSERT INTO documents (type, series, doc_number, sale_id, date, customer_id, total, created_by)
        VALUES
            ('invoice', p_series, 'INV-' || upper(p_series::text) || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid()),
            ('faktur',  p_series, 'FKT-' || upper(p_series::text) || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid());
    END IF;

    RETURN v_sale_id;
END;
$$;

-- ---------------------------------------------------------------------
-- 4. Proses jadwal kirim -> penjualan (invoice + faktur pada seri yang dipilih)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_scheduled_order(
    p_order_id UUID,
    p_saluran channel_type,
    p_catatan TEXT,
    p_series doc_series DEFAULT 'jagat'
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order RECORD;
    v_items JSONB;
    v_sale UUID;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;

    SELECT * INTO v_order FROM scheduled_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan terjadwal tidak ditemukan';
    END IF;
    IF v_order.status <> 'terjadwal' THEN
        RAISE EXCEPTION 'Pesanan sudah berstatus %', v_order.status;
    END IF;

    SELECT jsonb_agg(jsonb_build_object('product_unit_id', product_unit_id, 'qty', qty))
      INTO v_items
      FROM scheduled_order_items WHERE order_id = p_order_id;

    v_sale := public.create_sale(v_order.customer_id, 'penjualan', p_saluran, p_catatan, v_items, p_series);

    UPDATE scheduled_orders SET status = 'dikirim', sale_id = v_sale WHERE id = p_order_id;
    RETURN v_sale;
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Owner mengatur "nomor berikutnya" suatu seri (mis. melanjutkan dari nomor yang sedang berjalan)
--    Tidak boleh sama atau lebih kecil dari nomor tertinggi yang sudah dipakai pada seri itu.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_series_next_number(p_series doc_series, p_next INTEGER) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_max INTEGER;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh mengatur nomor dokumen';
    END IF;
    IF p_next IS NULL OR p_next < 1 OR p_next > 99999999 THEN
        RAISE EXCEPTION 'Nomor berikutnya harus antara 1 dan 99999999';
    END IF;

    SELECT COALESCE(MAX(substring(doc_number FROM '-([0-9]+)$')::int), 0)
      INTO v_max
      FROM documents
     WHERE doc_number ~ ('^(INV|FKT)-' || upper(p_series::text) || '-[0-9]+$');

    IF p_next <= v_max THEN
        RAISE EXCEPTION 'Nomor berikutnya harus lebih besar dari nomor tertinggi yang sudah dipakai (%)', v_max;
    END IF;

    UPDATE doc_series_counters SET last_number = p_next - 1 WHERE series = p_series;
END;
$$;

-- ---------------------------------------------------------------------
-- 6. Hak eksekusi
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, doc_series) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.process_scheduled_order(UUID, channel_type, TEXT, doc_series) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_series_next_number(doc_series, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, doc_series) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_scheduled_order(UUID, channel_type, TEXT, doc_series) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_series_next_number(doc_series, INTEGER) TO authenticated;
