-- =====================================================================
-- TAHAP 8: nama seri dokumen berupa TEKS BEBAS (menggantikan pilihan tetap jagat/sppg dari tahap 7)
--   Contoh nomor: INV-JAGAT-0054, FKT-JAGAT-0054, INV-SPPG-0001, INV-COMUNITY-0003
--   - Nama seri diisi di form Stok Keluar (dan saat memproses jadwal). Huruf besar/kecil bebas,
--     sistem mengubahnya menjadi HURUF BESAR dan membuang karakter selain huruf/angka. Panjang 2-20.
--   - Seri baru dibuat OTOMATIS saat pertama dipakai dan nomornya MULAI DARI 1.
--   - Invoice dan faktur dari satu penjualan memakai nomor urut yang sama.
--   - Owner dapat: mengatur "nomor berikutnya", menambah seri dengan nomor awal tertentu, dan RESET ke 1.
--   - RESET memulai putaran baru: dokumen lama tetap tersimpan, tetapi nomor baru bisa sama dengan nomor lama.
--   Dokumen lama (format INV/2026/10/0001) tidak berubah.
-- Syarat: tahap3 sampai tahap6 SUDAH dijalankan. Tahap7 boleh sudah atau belum dijalankan.
-- Aman dijalankan ulang. Jalankan di Supabase SQL Editor (tab New query yang kosong),
-- LALU pasang zip kode dan deploy ulang di Vercel (kode lama tidak cocok dengan database baru).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Daftar seri (nama bebas) beserta penghitungnya
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doc_series_list (
    name TEXT PRIMARY KEY CHECK (name ~ '^[A-Z0-9]{2,20}$'),
    last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),   -- nomor terakhir yang sudah dipakai
    epoch INTEGER NOT NULL DEFAULT 1 CHECK (epoch >= 1),               -- putaran; bertambah setiap RESET
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- pindahkan penghitung dari tahap 7 (bila ada)
DO $$
BEGIN
    IF to_regclass('public.doc_series_counters') IS NOT NULL THEN
        EXECUTE 'INSERT INTO doc_series_list (name, last_number)
                 SELECT upper(series::text), last_number FROM doc_series_counters
                 ON CONFLICT (name) DO NOTHING';
    END IF;
END $$;

-- seri awal agar langsung muncul sebagai saran (tidak mengubah nomor yang sudah ada)
INSERT INTO doc_series_list (name) VALUES ('JAGAT'), ('SPPG') ON CONFLICT (name) DO NOTHING;

ALTER TABLE doc_series_list ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS doc_series_list_select ON doc_series_list;
CREATE POLICY doc_series_list_select ON doc_series_list FOR SELECT TO authenticated USING (true);
-- perubahan hanya lewat fungsi create_sale, set_series_next_number, dan reset_series

-- ---------------------------------------------------------------------
-- 2. Kolom pada documents: series menjadi TEKS, tambah seq dan series_epoch
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'documents' AND column_name = 'series') THEN
        ALTER TABLE documents ALTER COLUMN series TYPE TEXT USING series::text;   -- dari tahap 7 (enum) menjadi teks
    ELSE
        ALTER TABLE documents ADD COLUMN series TEXT;
    END IF;
END $$;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS seq INTEGER;            -- nomor urut dalam seri
ALTER TABLE documents ADD COLUMN IF NOT EXISTS series_epoch INTEGER;   -- putaran seri saat dokumen dibuat

UPDATE documents SET series = upper(series) WHERE series IS NOT NULL AND series <> upper(series);
UPDATE documents
   SET seq = substring(doc_number FROM '-([0-9]+)$')::int,
       series_epoch = COALESCE(series_epoch, 1)
 WHERE series IS NOT NULL AND seq IS NULL AND doc_number ~ '-[0-9]+$';

-- nomor boleh sama setelah RESET, jadi keunikan dijaga per (seri, putaran, nomor, jenis dokumen)
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_doc_number_key;
CREATE INDEX IF NOT EXISTS idx_documents_doc_number ON documents (doc_number);
CREATE UNIQUE INDEX IF NOT EXISTS ux_documents_series_seq ON documents (series, series_epoch, seq, type) WHERE seq IS NOT NULL;

-- ---------------------------------------------------------------------
-- 3. Hapus versi lama fungsi (semua varian sebelumnya)
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.process_scheduled_order(UUID, channel_type, TEXT, document_type);
DROP FUNCTION IF EXISTS public.process_scheduled_order(UUID, channel_type, TEXT);
DROP FUNCTION IF EXISTS public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, document_type);
DROP FUNCTION IF EXISTS public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB);
DO $$
BEGIN
    BEGIN EXECUTE 'DROP FUNCTION IF EXISTS public.process_scheduled_order(UUID, channel_type, TEXT, doc_series)'; EXCEPTION WHEN undefined_object THEN NULL; END;
    BEGIN EXECUTE 'DROP FUNCTION IF EXISTS public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, doc_series)'; EXCEPTION WHEN undefined_object THEN NULL; END;
    BEGIN EXECUTE 'DROP FUNCTION IF EXISTS public.set_series_next_number(doc_series, INTEGER)'; EXCEPTION WHEN undefined_object THEN NULL; END;
END $$;

-- ---------------------------------------------------------------------
-- 4. create_sale: penjualan membuat invoice dan faktur dengan nomor seri bebas
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sale(
    p_customer_id UUID,
    p_jenis transaction_type,
    p_saluran channel_type,
    p_catatan TEXT,
    p_items JSONB,                    -- [{"product_unit_id": "...", "qty": 2}, ...]
    p_series TEXT DEFAULT NULL        -- nama seri dokumen (wajib untuk penjualan)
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
    v_series TEXT;
    v_no INTEGER;
    v_epoch INTEGER;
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

    IF p_jenis = 'penjualan' THEN
        v_series := upper(regexp_replace(COALESCE(p_series, ''), '[^A-Za-z0-9]', '', 'g'));
        IF length(v_series) < 2 OR length(v_series) > 20 THEN
            RAISE EXCEPTION 'Nama seri dokumen harus 2 sampai 20 huruf atau angka';
        END IF;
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

    -- penjualan: invoice dan faktur memakai nomor urut yang sama pada seri yang diketik
    IF p_jenis = 'penjualan' THEN
        INSERT INTO doc_series_list (name) VALUES (v_series) ON CONFLICT (name) DO NOTHING;   -- seri baru otomatis

        UPDATE doc_series_list SET last_number = last_number + 1
         WHERE name = v_series
        RETURNING last_number, epoch INTO v_no, v_epoch;

        v_nomor := repeat('0', GREATEST(4 - length(v_no::text), 0)) || v_no::text;   -- 54 -> 0054, 12345 -> 12345

        INSERT INTO documents (type, series, seq, series_epoch, doc_number, sale_id, date, customer_id, total, created_by)
        VALUES
            ('invoice', v_series, v_no, v_epoch, 'INV-' || v_series || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid()),
            ('faktur',  v_series, v_no, v_epoch, 'FKT-' || v_series || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid());
    END IF;

    RETURN v_sale_id;
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Proses jadwal kirim -> penjualan (invoice + faktur pada seri yang diketik)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_scheduled_order(
    p_order_id UUID,
    p_saluran channel_type,
    p_catatan TEXT,
    p_series TEXT DEFAULT NULL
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
-- 6. Owner: atur "nomor berikutnya" (sekaligus menambah seri baru dengan nomor awal tertentu)
--    Tidak boleh sama atau lebih kecil dari nomor tertinggi yang sudah dipakai pada putaran berjalan.
--    Untuk kembali ke 1 gunakan reset_series.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_series_next_number(p_series TEXT, p_next INTEGER) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT := upper(regexp_replace(COALESCE(p_series, ''), '[^A-Za-z0-9]', '', 'g'));
    v_epoch INTEGER;
    v_max INTEGER;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh mengatur nomor dokumen';
    END IF;
    IF length(v_name) < 2 OR length(v_name) > 20 THEN
        RAISE EXCEPTION 'Nama seri harus 2 sampai 20 huruf atau angka';
    END IF;
    IF p_next IS NULL OR p_next < 1 OR p_next > 99999999 THEN
        RAISE EXCEPTION 'Nomor berikutnya harus antara 1 dan 99999999';
    END IF;

    INSERT INTO doc_series_list (name) VALUES (v_name) ON CONFLICT (name) DO NOTHING;
    SELECT epoch INTO v_epoch FROM doc_series_list WHERE name = v_name FOR UPDATE;

    SELECT COALESCE(MAX(seq), 0) INTO v_max
      FROM documents WHERE series = v_name AND series_epoch = v_epoch;

    IF p_next <= v_max THEN
        RAISE EXCEPTION 'Nomor berikutnya harus lebih besar dari nomor tertinggi yang sudah dipakai (%). Untuk memulai dari 1 gunakan Reset.', v_max;
    END IF;

    UPDATE doc_series_list SET last_number = p_next - 1 WHERE name = v_name;
END;
$$;

-- ---------------------------------------------------------------------
-- 7. Owner: RESET suatu seri, nomor berikutnya kembali ke 1 (putaran baru)
--    Dokumen lama tidak dihapus; nomor baru bisa sama dengan nomor dokumen lama.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reset_series(p_series TEXT) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT := upper(regexp_replace(COALESCE(p_series, ''), '[^A-Za-z0-9]', '', 'g'));
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh mereset nomor dokumen';
    END IF;

    UPDATE doc_series_list SET last_number = 0, epoch = epoch + 1 WHERE name = v_name;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Seri "%" tidak ditemukan', v_name;
    END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- 8. Hak eksekusi
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.process_scheduled_order(UUID, channel_type, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_series_next_number(TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reset_series(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_scheduled_order(UUID, channel_type, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_series_next_number(TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_series(TEXT) TO authenticated;
