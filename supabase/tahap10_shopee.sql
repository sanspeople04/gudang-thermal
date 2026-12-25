-- =====================================================================
-- TAHAP 10: Integrasi Shopee Open Platform API v2
--   1. Anti-duplikasi pesanan Shopee di tabel sales (external_source, external_order_sn)
--   2. Tabel shopee_tokens (penyimpanan token OAuth yang otomatis ter-refresh, server-only)
--   3. Tabel shopee_sku_mappings (pemetaan SKU Shopee -> product_units lokal)
--   4. Tabel shopee_sync_logs (riwayat & audit sinkronisasi beserta SKU tidak cocok)
--   5. Seri dokumen otomatis 'SHOPEE' (INV-SHOPEE-xxxx & FKT-SHOPEE-xxxx)
--   6. RPC import_shopee_order (atomik: pelanggan khusus, harga Shopee, HPP lokal, potong stok, INV+FKT lunas)
--
-- Syarat: tahap3 sampai tahap9 SUDAH dijalankan. Aman dijalankan ulang (idempotent).
-- Jalankan SEKALI di Supabase SQL Editor (tab "New query" yang kosong).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Kolom penanda pesanan eksternal di tabel sales (pengaman anti-duplikasi)
-- ---------------------------------------------------------------------
ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS external_source TEXT,
    ADD COLUMN IF NOT EXISTS external_order_sn TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_external_order
    ON sales (external_source, external_order_sn)
    WHERE external_order_sn IS NOT NULL;

-- Pastikan seri dokumen SHOPEE tersedia untuk invoice & faktur pesanan Shopee
INSERT INTO doc_series_list (name) VALUES ('SHOPEE') ON CONFLICT (name) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Penyimpanan token OAuth Shopee (singleton id = 1, hanya diakses server via service_role)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shopee_tokens (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    env TEXT NOT NULL CHECK (env IN ('sandbox', 'production')),
    shop_id BIGINT NOT NULL,
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    access_token_expires_at TIMESTAMPTZ NOT NULL,
    refresh_token_expires_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE shopee_tokens ENABLE ROW LEVEL SECURITY;
-- Sengaja TANPA policy untuk authenticated/anon: hanya service_role di server yang boleh membaca/menulis token.

-- ---------------------------------------------------------------------
-- 3. Pemetaan SKU Shopee -> Satuan Produk Lokal (Opsi A)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shopee_sku_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shopee_sku TEXT NOT NULL,
    shopee_item_name TEXT,
    product_unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
    qty_multiplier INTEGER NOT NULL DEFAULT 1 CHECK (qty_multiplier >= 1),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_shopee_sku_mappings_sku
    ON shopee_sku_mappings (upper(trim(shopee_sku)));

ALTER TABLE shopee_sku_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ssm_select ON shopee_sku_mappings;
CREATE POLICY ssm_select ON shopee_sku_mappings FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS ssm_owner ON shopee_sku_mappings;
CREATE POLICY ssm_owner ON shopee_sku_mappings FOR ALL TO authenticated
  USING (public.get_my_role() = 'owner') WITH CHECK (public.get_my_role() = 'owner');

-- ---------------------------------------------------------------------
-- 4. Log riwayat sinkronisasi Shopee
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shopee_sync_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    env TEXT NOT NULL CHECK (env IN ('mock', 'sandbox', 'production')),
    trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'cron')),
    status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed')),
    fetched_count INTEGER NOT NULL DEFAULT 0,
    imported_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    unmapped_skus JSONB NOT NULL DEFAULT '[]'::jsonb,
    details JSONB NOT NULL DEFAULT '[]'::jsonb,
    error_message TEXT,
    created_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shopee_sync_logs_created ON shopee_sync_logs (created_at DESC);

ALTER TABLE shopee_sync_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ssl_select ON shopee_sync_logs;
CREATE POLICY ssl_select ON shopee_sync_logs FOR SELECT TO authenticated USING (true);
-- Penulisan log dilakukan dari server menggunakan service_role (aman untuk manual maupun cron).

-- ---------------------------------------------------------------------
-- 5. RPC atomik: impor 1 pesanan Shopee (status COMPLETED) ke sales, sale_items,
--    stock_movements, dan menerbitkan Invoice + Faktur (seri SHOPEE, status lunas).
--    Hanya dapat dieksekusi oleh service_role di server.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_shopee_order(
    p_order_sn TEXT,
    p_buyer_username TEXT,
    p_order_time TIMESTAMPTZ,
    p_items JSONB,               -- [{"product_unit_id": "...", "qty": 2, "unit_price": 325000, "discount_unit": 5000}]
    p_series TEXT DEFAULT 'SHOPEE',
    p_actor_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order_sn TEXT := trim(COALESCE(p_order_sn, ''));
    v_existing_id UUID;
    v_customer_id UUID;
    v_sale_id UUID;
    v_total BIGINT := 0;
    v_item RECORD;
    v_unit RECORD;
    v_price INTEGER;
    v_disc INTEGER;
    v_sub BIGINT;
    v_base INTEGER;
    v_stock INTEGER;
    v_buy INTEGER;
    v_active BOOLEAN;
    v_ts TIMESTAMPTZ := COALESCE(p_order_time, now());
    v_date DATE := (COALESCE(p_order_time, now()) AT TIME ZONE 'Asia/Jakarta')::date;
    v_series TEXT := upper(regexp_replace(COALESCE(NULLIF(trim(p_series), ''), 'SHOPEE'), '[^A-Za-z0-9]', '', 'g'));
    v_no INTEGER;
    v_epoch INTEGER;
    v_nomor TEXT;
    v_inv_id UUID;
    v_fkt_id UUID;
    v_note TEXT;
BEGIN
    IF length(v_order_sn) < 3 THEN
        RAISE EXCEPTION 'Nomor pesanan Shopee (order_sn) tidak valid';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Pesanan Shopee % tidak memiliki item valid', v_order_sn;
    END IF;

    IF length(v_series) < 2 OR length(v_series) > 20 THEN
        v_series := 'SHOPEE';
    END IF;

    -- 1. Cek anti-duplikasi berdasarkan order_sn
    SELECT id INTO v_existing_id
      FROM sales
     WHERE external_source = 'shopee' AND external_order_sn = v_order_sn
     LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'duplicate', 'sale_id', v_existing_id, 'document_ids', '[]'::jsonb);
    END IF;

    -- 2. Pastikan pelanggan khusus "Shopee Marketplace" tersedia
    SELECT id INTO v_customer_id
      FROM customers
     WHERE lower(name) = 'shopee marketplace'
     ORDER BY created_at ASC
     LIMIT 1;

    IF v_customer_id IS NULL THEN
        INSERT INTO customers (name, contact, address, is_active)
        VALUES ('Shopee Marketplace', NULL, 'Pelanggan Khusus Penjualan Online Shopee', true)
        RETURNING id INTO v_customer_id;
    ELSE
        UPDATE customers SET is_active = true WHERE id = v_customer_id AND is_active = false;
    END IF;

    v_note := 'Shopee #' || v_order_sn ||
              CASE WHEN NULLIF(trim(COALESCE(p_buyer_username, '')), '') IS NOT NULL
                   THEN ' (@' || trim(p_buyer_username) || ')'
                   ELSE '' END;

    -- 3. Buat header penjualan (saluran = online)
    INSERT INTO sales (
        customer_id, jenis_transaksi, saluran, catatan_saluran,
        total_amount, created_by, created_at, external_source, external_order_sn
    )
    VALUES (
        v_customer_id, 'penjualan', 'online', v_note,
        0, p_actor_id, v_ts, 'shopee', v_order_sn
    )
    RETURNING id INTO v_sale_id;

    -- 4. Proses tiap item: pakai harga aktual Shopee, HPP dari buy_price lokal, potong stok atomik
    FOR v_item IN
        SELECT (e->>'product_unit_id')::uuid AS unit_id,
               (e->>'qty')::int AS qty,
               GREATEST(0, COALESCE((e->>'unit_price')::int, 0)) AS unit_price,
               GREATEST(0, COALESCE((e->>'discount_unit')::int, 0)) AS discount_unit
          FROM jsonb_array_elements(p_items) AS e
    LOOP
        IF v_item.qty IS NULL OR v_item.qty < 1 THEN
            RAISE EXCEPTION 'Jumlah item minimal 1 pada pesanan %', v_order_sn;
        END IF;

        SELECT pu.id, pu.product_id, pu.base_qty_multiplier, p.name
          INTO v_unit
          FROM product_units pu JOIN products p ON p.id = pu.product_id
         WHERE pu.id = v_item.unit_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Satuan produk lokal tidak ditemukan pada pesanan %', v_order_sn;
        END IF;

        v_base := v_item.qty * v_unit.base_qty_multiplier;

        SELECT current_stock, buy_price, is_active
          INTO v_stock, v_buy, v_active
          FROM products WHERE id = v_unit.product_id FOR UPDATE;

        IF NOT v_active THEN
            RAISE EXCEPTION 'Produk "%" nonaktif (pesanan %)', v_unit.name, v_order_sn;
        END IF;
        IF v_stock < v_base THEN
            RAISE EXCEPTION 'Stok "%" tidak cukup untuk pesanan %: sisa %, diminta %', v_unit.name, v_order_sn, v_stock, v_base;
        END IF;

        v_price := v_item.unit_price;
        v_disc := LEAST(v_item.discount_unit, v_price);
        v_sub := (v_price - v_disc)::bigint * v_item.qty::bigint;

        INSERT INTO sale_items (
            sale_id, product_unit_id, qty, qty_base,
            unit_price, discount_unit, discount_overridden, override_reason,
            subtotal, cost_total
        )
        VALUES (
            v_sale_id, v_unit.id, v_item.qty, v_base,
            v_price, v_disc, true, 'Harga aktual Shopee #' || v_order_sn,
            v_sub, v_base::bigint * v_buy::bigint
        );

        INSERT INTO stock_movements (product_id, reason, qty_change, unit_cost, sale_id, note, created_by)
        VALUES (v_unit.product_id, 'penjualan', -v_base, v_buy, v_sale_id, v_note, p_actor_id);

        v_total := v_total + v_sub;
    END LOOP;

    UPDATE sales SET total_amount = v_total WHERE id = v_sale_id;

    -- 5. Terbitkan pasangan Invoice & Faktur seri SHOPEE dengan status LUNAS (karena pesanan Shopee COMPLETED)
    INSERT INTO doc_series_list (name) VALUES (v_series) ON CONFLICT (name) DO NOTHING;

    UPDATE doc_series_list SET last_number = last_number + 1
     WHERE name = v_series
    RETURNING last_number, epoch INTO v_no, v_epoch;

    v_nomor := repeat('0', GREATEST(4 - length(v_no::text), 0)) || v_no::text;

    INSERT INTO documents (
        type, series, seq, series_epoch, doc_number,
        sale_id, date, customer_id, total, status, paid_at, payment_method, created_by
    )
    VALUES (
        'invoice', v_series, v_no, v_epoch, 'INV-' || v_series || '-' || v_nomor,
        v_sale_id, v_date, v_customer_id, v_total, 'lunas', v_ts, 'transfer', p_actor_id
    )
    RETURNING id INTO v_inv_id;

    INSERT INTO documents (
        type, series, seq, series_epoch, doc_number,
        sale_id, date, customer_id, total, status, paid_at, payment_method, created_by
    )
    VALUES (
        'faktur', v_series, v_no, v_epoch, 'FKT-' || v_series || '-' || v_nomor,
        v_sale_id, v_date, v_customer_id, v_total, 'lunas', v_ts, 'transfer', p_actor_id
    )
    RETURNING id INTO v_fkt_id;

    RETURN jsonb_build_object(
        'status', 'imported',
        'sale_id', v_sale_id,
        'document_ids', jsonb_build_array(v_inv_id, v_fkt_id)
    );
END;
$$;

-- Hanya server (service_role) yang boleh memanggil import_shopee_order
REVOKE EXECUTE ON FUNCTION public.import_shopee_order(TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_shopee_order(TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, UUID) TO service_role;
