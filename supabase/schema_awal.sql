-- =====================================================================
-- SKEMA AWAL (TAHAP 1 & 2) - TANPA DATA DUMMY
-- Hanya dijalankan jika membuat database Supabase baru dari nol.
-- Jika database sudah jalan sampai tahap8.sql, LANGSUNG jalankan tahap9.sql.
-- =====================================================================

DO $$ BEGIN CREATE TYPE role_type AS ENUM ('owner', 'admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE product_type AS ENUM ('thermal', 'stiker', 'sampel'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE transaction_type AS ENUM ('penjualan', 'sampel'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE channel_type AS ENUM ('online', 'offline'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE stock_reason AS ENUM ('supplier', 'penjualan', 'sampel', 'rusak', 'retur', 'opname'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE order_status AS ENUM ('terjadwal', 'dikirim', 'dibatalkan'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE document_type AS ENUM ('invoice', 'faktur'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE document_status AS ENUM ('draft', 'terkirim', 'lunas', 'dibatalkan', 'gagal_dibuat'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id),
    role role_type NOT NULL DEFAULT 'admin',
    full_name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS business_settings (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    logo_path TEXT,
    bank_name TEXT NOT NULL,
    bank_account TEXT NOT NULL,
    account_owner TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    contact TEXT,
    address TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    type product_type NOT NULL,
    base_unit TEXT NOT NULL,
    buy_price INTEGER NOT NULL DEFAULT 0,
    current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    unit_name TEXT NOT NULL,
    base_qty_multiplier INTEGER NOT NULL DEFAULT 1 CHECK (base_qty_multiplier >= 1),
    sell_price INTEGER NOT NULL DEFAULT 0,
    UNIQUE(product_id, unit_name)
);

CREATE TABLE IF NOT EXISTS customer_product_discounts (
    customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
    product_unit_id UUID REFERENCES product_units(id) ON DELETE CASCADE,
    discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    PRIMARY KEY (customer_id, product_unit_id)
);

CREATE TABLE IF NOT EXISTS sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES customers(id),
    jenis_transaksi transaction_type NOT NULL,
    saluran channel_type,
    catatan_saluran TEXT,
    total_amount BIGINT NOT NULL,
    created_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    CHECK (jenis_transaksi = 'penjualan' OR (jenis_transaksi = 'sampel' AND total_amount = 0)),
    CHECK (jenis_transaksi = 'sampel' OR saluran IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS sale_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id UUID REFERENCES sales(id) ON DELETE CASCADE,
    product_unit_id UUID REFERENCES product_units(id),
    qty INTEGER NOT NULL CHECK (qty > 0),
    qty_base INTEGER NOT NULL CHECK (qty_base > 0),
    unit_price INTEGER NOT NULL,
    discount_unit INTEGER NOT NULL DEFAULT 0,
    discount_overridden BOOLEAN NOT NULL DEFAULT false,
    override_reason TEXT,
    subtotal BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES customers(id),
    delivery_date DATE NOT NULL,
    status order_status NOT NULL DEFAULT 'terjadwal',
    created_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scheduled_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID REFERENCES scheduled_orders(id) ON DELETE CASCADE,
    product_unit_id UUID REFERENCES product_units(id),
    qty INTEGER NOT NULL CHECK (qty > 0)
);

CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type document_type NOT NULL,
    doc_number TEXT NOT NULL,
    sale_id UUID REFERENCES sales(id),
    date DATE NOT NULL,
    customer_id UUID REFERENCES customers(id),
    total BIGINT NOT NULL,
    status document_status NOT NULL DEFAULT 'draft',
    file_path TEXT,
    cancel_reason TEXT,
    created_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_sequences (
    year_month TEXT PRIMARY KEY,
    invoice_seq INT DEFAULT 0,
    faktur_seq INT DEFAULT 0
);
