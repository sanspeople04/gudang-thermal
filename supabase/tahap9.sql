-- =====================================================================
-- TAHAP 9: Penyempurnaan CRUD, Stock Opname, Kartu Stok, Monitoring Piutang,
--          Dashboard RPC (anti batas 1000 baris), Sinkronisasi INV+FKT, BIGINT.
-- Syarat: tahap3 sampai tahap8 SUDAH dijalankan. Aman dijalankan ulang (idempotent).
-- Jalankan SEKALI di Supabase SQL Editor (tab "New query" yang kosong).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Enum opname & perluasan tipe nominal ke BIGINT (aman dari overflow > 2,1M)
-- ---------------------------------------------------------------------
ALTER TYPE stock_reason ADD VALUE IF NOT EXISTS 'opname';

ALTER TABLE sales      ALTER COLUMN total_amount TYPE BIGINT;
ALTER TABLE sale_items ALTER COLUMN subtotal     TYPE BIGINT;
ALTER TABLE sale_items ALTER COLUMN cost_total   TYPE BIGINT;
ALTER TABLE documents  ALTER COLUMN total        TYPE BIGINT;
ALTER TABLE expenses   ALTER COLUMN jumlah       TYPE BIGINT;

-- ---------------------------------------------------------------------
-- 2. Kolom baru di berbagai tabel
-- ---------------------------------------------------------------------
-- Satuan produk bisa dinonaktifkan tanpa merusak riwayat transaksi
ALTER TABLE product_units ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Catatan pada jadwal kirim
ALTER TABLE scheduled_orders ADD COLUMN IF NOT EXISTS note TEXT;

-- Tanggal lunas dan metode pembayaran di dokumen
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS payment_method TEXT;

-- Pembatalan/koreksi riwayat stok manual (supplier, retur, rusak, opname)
ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES profiles(id),
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS reverses_id UUID REFERENCES stock_movements(id);

-- Perbarui constraint CHECK stock_movements agar mendukung 'opname' (+/-)
DO $$
DECLARE c record;
BEGIN
    FOR c IN
        SELECT conname
          FROM pg_constraint
         WHERE conrelid = 'public.stock_movements'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%reason%'
    LOOP
        EXECUTE format('ALTER TABLE public.stock_movements DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_qty_check CHECK (
    (reason = 'supplier' AND qty_change > 0) OR
    (reason IN ('penjualan', 'sampel', 'rusak') AND qty_change < 0) OR
    (reason IN ('retur', 'opname') AND qty_change <> 0)
);

-- Pastikan business_settings boleh di-INSERT (untuk upsert pada database kosong) oleh owner
DROP POLICY IF EXISTS bs_insert ON business_settings;
CREATE POLICY bs_insert ON business_settings FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() = 'owner');

-- ---------------------------------------------------------------------
-- 3. create_sale: cek pelanggan aktif, BIGINT, dukung diskon override khusus owner
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sale(
    p_customer_id UUID,
    p_jenis transaction_type,
    p_saluran channel_type,
    p_catatan TEXT,
    p_items JSONB,                    -- [{"product_unit_id": "...", "qty": 2, "override_discount": 5000, "override_reason": "..."}]
    p_series TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role role_type := public.get_my_role();
    v_sale_id UUID;
    v_total BIGINT := 0;
    v_item RECORD;
    v_unit RECORD;
    v_price INTEGER;
    v_disc INTEGER;
    v_overridden BOOLEAN;
    v_override_reason TEXT;
    v_sub BIGINT;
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
    IF auth.uid() IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;
    IF p_jenis = 'penjualan' AND p_saluran IS NULL THEN
        RAISE EXCEPTION 'Saluran wajib diisi untuk penjualan';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Minimal 1 produk';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND is_active = true) THEN
        RAISE EXCEPTION 'Pelanggan tidak ditemukan atau sudah dinonaktifkan';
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
        SELECT (e->>'product_unit_id')::uuid AS unit_id,
               (e->>'qty')::int AS qty,
               CASE WHEN e ? 'override_discount' AND e->>'override_discount' IS NOT NULL AND e->>'override_discount' <> ''
                    THEN (e->>'override_discount')::int ELSE NULL END AS override_discount,
               NULLIF(trim(COALESCE(e->>'override_reason', '')), '') AS override_reason
          FROM jsonb_array_elements(p_items) AS e
    LOOP
        IF v_item.qty IS NULL OR v_item.qty < 1 THEN
            RAISE EXCEPTION 'Jumlah minimal 1';
        END IF;

        SELECT pu.id, pu.product_id, pu.base_qty_multiplier, pu.sell_price, pu.is_active AS unit_active, p.name
          INTO v_unit
          FROM product_units pu JOIN products p ON p.id = pu.product_id
         WHERE pu.id = v_item.unit_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk atau satuan tidak ditemukan';
        END IF;
        IF NOT v_unit.unit_active THEN
            RAISE EXCEPTION 'Satuan untuk produk "%" sudah dinonaktifkan', v_unit.name;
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

        v_overridden := false;
        v_override_reason := NULL;

        IF p_jenis = 'sampel' THEN
            v_price := 0;
            v_disc := 0;
        ELSE
            v_price := v_unit.sell_price;
            IF v_item.override_discount IS NOT NULL THEN
                IF v_role <> 'owner' THEN
                    RAISE EXCEPTION 'Hanya owner yang boleh mengubah diskon langsung di transaksi';
                END IF;
                IF v_item.override_discount < 0 OR v_item.override_discount > v_price THEN
                    RAISE EXCEPTION 'Diskon khusus "%" harus antara 0 dan Rp %', v_unit.name, v_price;
                END IF;
                v_disc := v_item.override_discount;
                v_overridden := true;
                v_override_reason := v_item.override_reason;
            ELSE
                SELECT COALESCE(MAX(discount_amount), 0) INTO v_disc
                  FROM customer_product_discounts
                 WHERE customer_id = p_customer_id AND product_unit_id = v_unit.id;
                v_disc := LEAST(v_disc, v_price);
            END IF;
        END IF;

        v_sub := (v_price - v_disc)::bigint * v_item.qty::bigint;

        INSERT INTO sale_items (sale_id, product_unit_id, qty, qty_base, unit_price, discount_unit, discount_overridden, override_reason, subtotal, cost_total)
        VALUES (v_sale_id, v_unit.id, v_item.qty, v_base, v_price, v_disc, v_overridden, v_override_reason, v_sub, v_base::bigint * v_buy::bigint);

        INSERT INTO stock_movements (product_id, reason, qty_change, unit_cost, sale_id, created_by)
        VALUES (v_unit.product_id, p_jenis::text::stock_reason, -v_base, v_buy, v_sale_id, auth.uid());

        v_total := v_total + v_sub;
    END LOOP;

    UPDATE sales SET total_amount = v_total WHERE id = v_sale_id;

    IF p_jenis = 'penjualan' THEN
        INSERT INTO doc_series_list (name) VALUES (v_series) ON CONFLICT (name) DO NOTHING;

        UPDATE doc_series_list SET last_number = last_number + 1
         WHERE name = v_series
        RETURNING last_number, epoch INTO v_no, v_epoch;

        v_nomor := repeat('0', GREATEST(4 - length(v_no::text), 0)) || v_no::text;

        INSERT INTO documents (type, series, seq, series_epoch, doc_number, sale_id, date, customer_id, total, created_by)
        VALUES
            ('invoice', v_series, v_no, v_epoch, 'INV-' || v_series || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid()),
            ('faktur',  v_series, v_no, v_epoch, 'FKT-' || v_series || '-' || v_nomor, v_sale_id, v_date, p_customer_id, v_total, auth.uid());
    END IF;

    RETURN v_sale_id;
END;
$$;

-- ---------------------------------------------------------------------
-- 4. Sinkronisasi status dokumen (INV + FKT dari satu transaksi) + metode & tanggal bayar
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_document_status(UUID, document_status, TEXT);

CREATE OR REPLACE FUNCTION public.set_document_status(
    p_id UUID,
    p_status document_status,
    p_reason TEXT DEFAULT NULL,
    p_payment_method TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role role_type := public.get_my_role();
    v_doc RECORD;
    v_method TEXT := NULLIF(trim(COALESCE(p_payment_method, '')), '');
BEGIN
    IF auth.uid() IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;

    SELECT id, sale_id, status INTO v_doc FROM documents WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dokumen tidak ditemukan';
    END IF;
    IF v_doc.status IN ('lunas', 'dibatalkan') THEN
        RAISE EXCEPTION 'Dokumen berstatus % sudah final dan tidak bisa diubah', v_doc.status;
    END IF;

    IF p_status = 'terkirim' THEN
        IF v_doc.status <> 'draft' THEN
            RAISE EXCEPTION 'Hanya dokumen draft yang bisa ditandai terkirim';
        END IF;
        UPDATE documents
           SET status = 'terkirim'
         WHERE id = p_id;
        -- Sinkronkan pasangan dokumen dari penjualan yang sama jika masih draft
        IF v_doc.sale_id IS NOT NULL THEN
            UPDATE documents
               SET status = 'terkirim'
             WHERE sale_id = v_doc.sale_id AND id <> p_id AND status = 'draft';
        END IF;

    ELSIF p_status = 'lunas' THEN
        IF v_role <> 'owner' THEN
            RAISE EXCEPTION 'Hanya owner yang boleh menandai lunas';
        END IF;
        IF v_method IS NOT NULL AND v_method NOT IN ('transfer', 'tunai', 'qris', 'lainnya') THEN
            RAISE EXCEPTION 'Metode pembayaran tidak valid';
        END IF;
        UPDATE documents
           SET status = 'lunas',
               paid_at = now(),
               payment_method = COALESCE(v_method, 'transfer')
         WHERE (id = p_id OR (v_doc.sale_id IS NOT NULL AND sale_id = v_doc.sale_id))
           AND status NOT IN ('lunas', 'dibatalkan');

    ELSIF p_status = 'dibatalkan' THEN
        IF v_role <> 'owner' THEN
            RAISE EXCEPTION 'Hanya owner yang boleh membatalkan dokumen';
        END IF;
        IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
            RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
        END IF;
        UPDATE documents
           SET status = 'dibatalkan',
               cancel_reason = trim(p_reason)
         WHERE (id = p_id OR (v_doc.sale_id IS NOT NULL AND sale_id = v_doc.sale_id))
           AND status <> 'dibatalkan';
    ELSE
        RAISE EXCEPTION 'Status tidak diizinkan';
    END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Stock Opname & Pembatalan/Koreksi Pergerakan Stok Manual (owner)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_stock_opname(
    p_product_id UUID,
    p_actual_stock INTEGER,
    p_note TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prod RECORD;
    v_diff INTEGER;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh melakukan stock opname';
    END IF;
    IF p_actual_stock IS NULL OR p_actual_stock < 0 THEN
        RAISE EXCEPTION 'Stok fisik tidak boleh negatif';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 3 THEN
        RAISE EXCEPTION 'Catatan alasan opname wajib diisi (minimal 3 karakter)';
    END IF;

    SELECT id, name, current_stock, buy_price INTO v_prod
      FROM products WHERE id = p_product_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produk tidak ditemukan';
    END IF;

    v_diff := p_actual_stock - v_prod.current_stock;
    IF v_diff = 0 THEN
        RAISE EXCEPTION 'Stok fisik sama dengan stok sistem (%), tidak ada selisih', v_prod.current_stock;
    END IF;

    INSERT INTO stock_movements (product_id, reason, qty_change, unit_cost, note, created_by)
    VALUES (
        v_prod.id,
        'opname',
        v_diff,
        v_prod.buy_price,
        'Opname (' || v_prod.current_stock || ' -> ' || p_actual_stock || '): ' || trim(p_note),
        auth.uid()
    );

    RETURN v_diff;
END;
$$;

CREATE OR REPLACE FUNCTION public.void_stock_movement(
    p_movement_id UUID,
    p_reason TEXT
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_mov RECORD;
    v_prod RECORD;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh membatalkan riwayat stok';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'Alasan pembatalan wajib diisi (minimal 3 karakter)';
    END IF;

    SELECT * INTO v_mov FROM stock_movements WHERE id = p_movement_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Riwayat stok tidak ditemukan';
    END IF;
    IF v_mov.sale_id IS NOT NULL OR v_mov.reason IN ('penjualan', 'sampel') THEN
        RAISE EXCEPTION 'Riwayat dari transaksi penjualan/sampel dibatalkan lewat tab Transaksi';
    END IF;
    IF v_mov.voided_at IS NOT NULL THEN
        RAISE EXCEPTION 'Riwayat stok ini sudah dibatalkan sebelumnya';
    END IF;
    IF v_mov.reverses_id IS NOT NULL THEN
        RAISE EXCEPTION 'Baris koreksi pembatalan tidak bisa dibatalkan lagi';
    END IF;

    SELECT id, name, current_stock INTO v_prod
      FROM products WHERE id = v_mov.product_id FOR UPDATE;
    IF v_prod.current_stock - v_mov.qty_change < 0 THEN
        RAISE EXCEPTION 'Tidak bisa dibatalkan: stok "%" saat ini (%) lebih kecil dari jumlah yang akan dikurangi (%)',
            v_prod.name, v_prod.current_stock, v_mov.qty_change;
    END IF;

    UPDATE stock_movements
       SET voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
     WHERE id = p_movement_id;

    INSERT INTO stock_movements (product_id, reason, qty_change, unit_cost, note, reverses_id, created_by)
    VALUES (
        v_mov.product_id,
        'opname',
        -v_mov.qty_change,
        v_mov.unit_cost,
        'Koreksi pembatalan (' || v_mov.reason::text || '): ' || trim(p_reason),
        v_mov.id,
        auth.uid()
    );
END;
$$;

-- ---------------------------------------------------------------------
-- 6. Jadwal Kirim: tambah catatan + fungsi EDIT jadwal kirim
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_scheduled_order(UUID, DATE, JSONB);

CREATE OR REPLACE FUNCTION public.create_scheduled_order(
    p_customer_id UUID,
    p_delivery_date DATE,
    p_items JSONB,
    p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_item RECORD;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;
    IF p_delivery_date < (now() AT TIME ZONE 'Asia/Jakarta')::date THEN
        RAISE EXCEPTION 'Tanggal kirim tidak boleh sebelum hari ini';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Minimal 1 produk';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND is_active = true) THEN
        RAISE EXCEPTION 'Pelanggan tidak ditemukan atau nonaktif';
    END IF;

    INSERT INTO scheduled_orders (customer_id, delivery_date, note, created_by)
    VALUES (p_customer_id, p_delivery_date, NULLIF(trim(COALESCE(p_note, '')), ''), auth.uid())
    RETURNING id INTO v_id;

    FOR v_item IN
        SELECT (e->>'product_unit_id')::uuid AS unit_id, (e->>'qty')::int AS qty
          FROM jsonb_array_elements(p_items) AS e
    LOOP
        IF v_item.qty IS NULL OR v_item.qty < 1 THEN
            RAISE EXCEPTION 'Jumlah minimal 1';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM product_units pu JOIN products p ON p.id = pu.product_id
             WHERE pu.id = v_item.unit_id AND pu.is_active = true AND p.is_active = true
        ) THEN
            RAISE EXCEPTION 'Produk atau satuan tidak ditemukan atau nonaktif';
        END IF;
        INSERT INTO scheduled_order_items (order_id, product_unit_id, qty)
        VALUES (v_id, v_item.unit_id, v_item.qty);
    END LOOP;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_scheduled_order(
    p_order_id UUID,
    p_customer_id UUID,
    p_delivery_date DATE,
    p_items JSONB,
    p_note TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order RECORD;
    v_item RECORD;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;

    SELECT * INTO v_order FROM scheduled_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan terjadwal tidak ditemukan';
    END IF;
    IF v_order.status <> 'terjadwal' THEN
        RAISE EXCEPTION 'Hanya pesanan berstatus terjadwal yang bisa diubah';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Minimal 1 produk';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND is_active = true) THEN
        RAISE EXCEPTION 'Pelanggan tidak ditemukan atau nonaktif';
    END IF;

    UPDATE scheduled_orders
       SET customer_id = p_customer_id,
           delivery_date = p_delivery_date,
           note = NULLIF(trim(COALESCE(p_note, '')), '')
     WHERE id = p_order_id;

    DELETE FROM scheduled_order_items WHERE order_id = p_order_id;

    FOR v_item IN
        SELECT (e->>'product_unit_id')::uuid AS unit_id, (e->>'qty')::int AS qty
          FROM jsonb_array_elements(p_items) AS e
    LOOP
        IF v_item.qty IS NULL OR v_item.qty < 1 THEN
            RAISE EXCEPTION 'Jumlah minimal 1';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM product_units WHERE id = v_item.unit_id) THEN
            RAISE EXCEPTION 'Produk atau satuan tidak ditemukan';
        END IF;
        INSERT INTO scheduled_order_items (order_id, product_unit_id, qty)
        VALUES (p_order_id, v_item.unit_id, v_item.qty);
    END LOOP;
END;
$$;

-- ---------------------------------------------------------------------
-- 7. Hapus Seri Dokumen yang belum pernah terpakai (owner)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_series(p_series TEXT) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT := upper(regexp_replace(COALESCE(p_series, ''), '[^A-Za-z0-9]', '', 'g'));
    v_row RECORD;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh menghapus seri dokumen';
    END IF;

    SELECT * INTO v_row FROM doc_series_list WHERE name = v_name FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Seri "%" tidak ditemukan', v_name;
    END IF;

    IF v_row.last_number > 0 OR v_row.epoch > 1 OR EXISTS (SELECT 1 FROM documents WHERE series = v_name) THEN
        RAISE EXCEPTION 'Seri "%" sudah pernah dipakai pada dokumen, tidak bisa dihapus', v_name;
    END IF;

    DELETE FROM doc_series_list WHERE name = v_name;
END;
$$;

-- ---------------------------------------------------------------------
-- 8. Dashboard RPC: agregasi 5 bulan + ringkasan bulan ini + piutang jatuh tempo
--    Menghindari batas 1.000 baris PostgREST!
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dashboard_ringkasan()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today DATE := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    v_first_month DATE := date_trunc('month', v_today)::date;
    v_start_5m DATE := (v_first_month - INTERVAL '4 months')::date;
    v_cur_ym TEXT := to_char(v_today, 'YYYY-MM');
    v_terms INT := COALESCE((SELECT payment_terms_days FROM business_settings WHERE id = 1), 7);
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;

    WITH s AS (
        SELECT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS ym,
               saluran,
               total_amount
          FROM sales
         WHERE jenis_transaksi = 'penjualan'
           AND voided_at IS NULL
           AND (created_at AT TIME ZONE 'Asia/Jakarta')::date >= v_start_5m
    ),
    unpaid AS (
        SELECT d.id,
               d.doc_number,
               d.date,
               d.total,
               d.status,
               c.name AS customer_name,
               CASE WHEN v_terms > 0 THEN (d.date + v_terms) ELSE NULL END AS due_date,
               CASE WHEN v_terms > 0 AND (d.date + v_terms) < v_today THEN true ELSE false END AS is_overdue
          FROM documents d
          LEFT JOIN customers c ON c.id = d.customer_id
         WHERE d.type = 'invoice'
           AND d.status IN ('draft', 'terkirim')
    )
    SELECT jsonb_build_object(
        'bulan_ini', jsonb_build_object(
            'omzet', COALESCE((SELECT SUM(total_amount) FROM s WHERE ym = v_cur_ym), 0),
            'transaksi', (SELECT COUNT(*) FROM s WHERE ym = v_cur_ym),
            'piutang_total', COALESCE((SELECT SUM(total) FROM unpaid), 0),
            'piutang_jumlah', (SELECT COUNT(*) FROM unpaid),
            'jatuh_tempo_jumlah', (SELECT COUNT(*) FROM unpaid WHERE is_overdue)
        ),
        'tren', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'ym', t.ym,
                    'online', t.online,
                    'offline', t.offline
                ) ORDER BY t.ym
            )
            FROM (
                SELECT ym,
                       COALESCE(SUM(CASE WHEN saluran = 'online' THEN total_amount ELSE 0 END), 0) AS online,
                       COALESCE(SUM(CASE WHEN saluran <> 'online' OR saluran IS NULL THEN total_amount ELSE 0 END), 0) AS offline
                  FROM s
                 GROUP BY ym
            ) t
        ), '[]'::jsonb),
        'piutang', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', u.id,
                    'doc_number', u.doc_number,
                    'date', u.date,
                    'due_date', u.due_date,
                    'is_overdue', u.is_overdue,
                    'customer_name', u.customer_name,
                    'total', u.total,
                    'status', u.status
                ) ORDER BY u.is_overdue DESC, u.date ASC
            )
            FROM (SELECT * FROM unpaid ORDER BY is_overdue DESC, date ASC LIMIT 10) u
        ), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------
-- 9. Kartu Stok per Produk (dengan saldo berjalan / running balance)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kartu_stok_produk(
    p_product_id UUID,
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS NULL THEN
        RAISE EXCEPTION 'Tidak berwenang. Silakan login ulang.';
    END IF;

    WITH gerak AS (
        SELECT m.id,
               m.created_at,
               m.reason,
               m.qty_change,
               m.unit_cost,
               m.note,
               m.sale_id,
               m.voided_at,
               m.void_reason,
               m.reverses_id,
               pr.full_name AS actor,
               SUM(m.qty_change) OVER (ORDER BY m.created_at ASC, m.id ASC)::bigint AS saldo
          FROM stock_movements m
          LEFT JOIN profiles pr ON pr.id = m.created_by
         WHERE m.product_id = p_product_id
    )
    SELECT jsonb_build_object(
        'jumlah', (SELECT COUNT(*) FROM gerak),
        'baris', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', g.id,
                    'created_at', g.created_at,
                    'reason', g.reason,
                    'qty_change', g.qty_change,
                    'saldo', g.saldo,
                    'unit_cost', g.unit_cost,
                    'note', g.note,
                    'sale_id', g.sale_id,
                    'voided_at', g.voided_at,
                    'void_reason', g.void_reason,
                    'reverses_id', g.reverses_id,
                    'actor', g.actor
                ) ORDER BY g.created_at DESC, g.id DESC
            )
            FROM (SELECT * FROM gerak ORDER BY created_at DESC, id DESC LIMIT v_limit OFFSET v_offset) g
        ), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------
-- 10. Perbarui laporan_keuangan (kecualikan pergerakan stok yang dibatalkan)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.laporan_keuangan(p_from DATE DEFAULT NULL, p_to DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_from DATE := COALESCE(p_from, DATE '2000-01-01');
    v_to DATE := COALESCE(p_to, (now() AT TIME ZONE 'Asia/Jakarta')::date);
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'Hanya owner yang boleh melihat laporan keuangan';
    END IF;

    WITH s AS (
        SELECT id, jenis_transaksi, total_amount, to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS bln
          FROM sales
         WHERE voided_at IS NULL
           AND (created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN v_from AND v_to
    ),
    ev AS (
        -- omzet penjualan
        SELECT s.bln AS bln, s.total_amount::bigint AS omzet, 0::bigint AS hpp, 0::bigint AS biaya_sampel,
               0::bigint AS rusak, 0::bigint AS biaya_ops, 0::bigint AS belanja
          FROM s WHERE s.jenis_transaksi = 'penjualan'
        UNION ALL
        -- modal barang yang terjual (HPP)
        SELECT s.bln, 0::bigint, si.cost_total::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint
          FROM s JOIN sale_items si ON si.sale_id = s.id WHERE s.jenis_transaksi = 'penjualan'
        UNION ALL
        -- modal barang yang dikirim sebagai sampel
        SELECT s.bln, 0::bigint, 0::bigint, si.cost_total::bigint, 0::bigint, 0::bigint, 0::bigint
          FROM s JOIN sale_items si ON si.sale_id = s.id WHERE s.jenis_transaksi = 'sampel'
        UNION ALL
        -- barang rusak (yang tidak dibatalkan)
        SELECT to_char(m.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM'), 0::bigint, 0::bigint, 0::bigint,
               ((-m.qty_change)::bigint * COALESCE(m.unit_cost, 0)), 0::bigint, 0::bigint
          FROM stock_movements m
         WHERE m.reason = 'rusak'
           AND m.voided_at IS NULL
           AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN v_from AND v_to
        UNION ALL
        -- biaya operasional
        SELECT to_char(e.tanggal, 'YYYY-MM'), 0::bigint, 0::bigint, 0::bigint, 0::bigint, e.jumlah::bigint, 0::bigint
          FROM expenses e WHERE e.tanggal BETWEEN v_from AND v_to
        UNION ALL
        -- belanja stok dari supplier (stok awal dan yang dibatalkan tidak dihitung)
        SELECT to_char(m.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM'), 0::bigint, 0::bigint, 0::bigint,
               0::bigint, 0::bigint, (m.qty_change::bigint * COALESCE(m.unit_cost, 0))
          FROM stock_movements m
         WHERE m.reason = 'supplier' AND NOT m.is_opening AND m.voided_at IS NULL
           AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN v_from AND v_to
    )
    SELECT jsonb_build_object(
        'total', (
            SELECT jsonb_build_object(
                'omzet', COALESCE(SUM(omzet), 0),
                'hpp', COALESCE(SUM(hpp), 0),
                'biaya_sampel', COALESCE(SUM(biaya_sampel), 0),
                'kerugian_rusak', COALESCE(SUM(rusak), 0),
                'biaya_operasional', COALESCE(SUM(biaya_ops), 0),
                'belanja_stok', COALESCE(SUM(belanja), 0)
            ) FROM ev
        ),
        'bulanan', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                       'bulan', x.bln, 'omzet', x.omzet, 'hpp', x.hpp, 'biaya_sampel', x.biaya_sampel,
                       'kerugian_rusak', x.rusak, 'biaya_operasional', x.biaya_ops, 'belanja_stok', x.belanja
                   ) ORDER BY x.bln)
              FROM (
                  SELECT bln, SUM(omzet) AS omzet, SUM(hpp) AS hpp, SUM(biaya_sampel) AS biaya_sampel,
                         SUM(rusak) AS rusak, SUM(biaya_ops) AS biaya_ops, SUM(belanja) AS belanja
                    FROM ev GROUP BY bln
              ) x
        ), '[]'::jsonb),
        'biaya_kategori', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('kategori', k.kategori, 'jumlah', k.j) ORDER BY k.j DESC)
              FROM (
                  SELECT kategori, SUM(jumlah) AS j FROM expenses
                   WHERE tanggal BETWEEN v_from AND v_to GROUP BY kategori
              ) k
        ), '[]'::jsonb),
        'produk', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('nama', d.nama, 'omzet', d.omzet, 'hpp', d.hpp) ORDER BY d.omzet DESC)
              FROM (
                  SELECT p.name AS nama, SUM(si.subtotal) AS omzet, SUM(si.cost_total) AS hpp
                    FROM sale_items si
                    JOIN s ON s.id = si.sale_id AND s.jenis_transaksi = 'penjualan'
                    JOIN product_units pu ON pu.id = si.product_unit_id
                    JOIN products p ON p.id = pu.product_id
                   GROUP BY p.id, p.name
              ) d
        ), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------
-- 11. Hak eksekusi fungsi
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_document_status(UUID, document_status, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_stock_opname(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.void_stock_movement(UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_scheduled_order(UUID, DATE, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.update_scheduled_order(UUID, UUID, DATE, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_series(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.dashboard_ringkasan() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.kartu_stok_produk(UUID, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.laporan_keuangan(DATE, DATE) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_sale(UUID, transaction_type, channel_type, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_document_status(UUID, document_status, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_stock_opname(UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_stock_movement(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_scheduled_order(UUID, DATE, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_scheduled_order(UUID, UUID, DATE, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_series(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_ringkasan() TO authenticated;
GRANT EXECUTE ON FUNCTION public.kartu_stok_produk(UUID, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.laporan_keuangan(DATE, DATE) TO authenticated;
