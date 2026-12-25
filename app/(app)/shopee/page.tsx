import { Store } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { getSafeShopeeConfigStatus } from '@/lib/shopee/config'
import { getStoredShopeeTokenInfo } from '@/lib/shopee/auth'
import { MOCK_SAMPLE_SKUS } from '@/lib/shopee/mock'
import { tanggalWaktu } from '@/lib/format'
import type { UnmappedSkuInfo } from '@/lib/shopee/types'
import ShopeeSyncPanel from '@/components/shopee/ShopeeSyncPanel'
import SkuMappingPanel, { type LocalUnitOption, type SkuMappingItem } from '@/components/shopee/SkuMappingPanel'
import { Pesan } from '@/components/ui'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type UnitRow = {
  id: string
  unit_name: string
  base_qty_multiplier: number
  is_active: boolean
  products: { name: string; base_unit: string; current_stock: number; is_active: boolean } | null
}

type MappingRow = {
  id: string
  shopee_sku: string
  shopee_item_name: string | null
  product_unit_id: string
  qty_multiplier: number
  product_units: { unit_name: string; base_qty_multiplier: number; products: { name: string; base_unit: string } | null } | null
}

type SyncLogRow = {
  id: string
  env: string
  trigger_type: string
  status: 'success' | 'partial' | 'failed'
  fetched_count: number
  imported_count: number
  skipped_count: number
  failed_count: number
  unmapped_skus: UnmappedSkuInfo[] | null
  error_message: string | null
  created_at: string
  profiles: { full_name: string } | null
}

const MODE_LABEL: Record<string, { judul: string; badge: string; deskripsi: string }> = {
  mock: {
    judul: 'SIMULASI (MOCK)',
    badge: 'bg-accent/25 border-accent text-primary',
    deskripsi: 'Menggunakan data simulasi berformat Shopee Open Platform API v2. Aman untuk uji coba alur tarik order, pemetaan SKU, potong stok, dan penerbitan invoice/faktur tanpa kredensial Shopee.',
  },
  sandbox: {
    judul: 'SANDBOX (UJI COBA)',
    badge: 'bg-page border-primary text-primary',
    deskripsi: 'Terhubung ke lingkungan uji coba Shopee Open Platform (partner.test-stable.shopeemobile.com).',
  },
  production: {
    judul: 'LIVE (PRODUCTION)',
    badge: 'bg-safe border-primary text-primary',
    deskripsi: 'Terhubung langsung ke toko Shopee asli (partner.shopeemobile.com). Transaksi COMPLETED akan ditarik ke database produksi.',
  },
}

const LOG_STATUS_CLS: Record<string, string> = {
  success: 'bg-safe border-primary/40 text-primary',
  partial: 'bg-accent/20 border-accent text-primary',
  failed: 'bg-danger/10 border-danger text-danger',
}

export default async function ShopeePage({
  searchParams,
}: {
  searchParams: Promise<{ auth?: string; msg?: string }>
}) {
  const user = await requireRole(['owner', 'admin'])
  const isOwner = user.role === 'owner'
  const sp = await searchParams
  const supabase = await createClient()

  const cfgStatus = getSafeShopeeConfigStatus()
  const [tokenInfo, unitRes, mappingRes, logsRes] = await Promise.all([
    getStoredShopeeTokenInfo(),
    supabase
      .from('product_units')
      .select('id, unit_name, base_qty_multiplier, is_active, products(name, base_unit, current_stock, is_active)')
      .eq('is_active', true),
    supabase
      .from('shopee_sku_mappings')
      .select('id, shopee_sku, shopee_item_name, product_unit_id, qty_multiplier, product_units(unit_name, base_qty_multiplier, products(name, base_unit))')
      .order('shopee_sku'),
    supabase
      .from('shopee_sync_logs')
      .select('id, env, trigger_type, status, fetched_count, imported_count, skipped_count, failed_count, unmapped_skus, error_message, created_at, profiles:created_by(full_name)')
      .order('created_at', { ascending: false })
      .limit(20),
  ])

  const schemaBelumJalan = Boolean(mappingRes.error || logsRes.error)

  const units: LocalUnitOption[] = ((unitRes.data ?? []) as unknown as UnitRow[])
    .filter((u) => u.products?.is_active)
    .map((u) => ({
      id: u.id,
      label: `${u.products!.name} (${u.unit_name})`,
      sublabel: `Isi ${u.base_qty_multiplier} ${u.products!.base_unit} · Stok ${u.products!.current_stock.toLocaleString('id-ID')} ${u.products!.base_unit}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))

  const mappings: SkuMappingItem[] = ((mappingRes.data ?? []) as unknown as MappingRow[]).map((m) => ({
    id: m.id,
    shopee_sku: m.shopee_sku,
    shopee_item_name: m.shopee_item_name,
    product_unit_id: m.product_unit_id,
    qty_multiplier: m.qty_multiplier,
    unitLabel: m.product_units?.products
      ? `${m.product_units.products.name} (${m.product_units.unit_name})`
      : 'Satuan tidak ditemukan',
  }))

  const logs = (logsRes.data ?? []) as unknown as SyncLogRow[]
  const modeInfo = MODE_LABEL[cfgStatus.env]

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div className="border-b border-divider pb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2">
            <Store size={24} /> Integrasi Shopee
          </h2>
          <p className="text-[13px] text-secondary mt-1">
            Tarik pesanan selesai (COMPLETED) dari Shopee Open Platform API v2 untuk mencatat penjualan, memotong stok, dan menerbitkan Invoice &amp; Faktur otomatis.
          </p>
        </div>
        <span className={`border px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider font-semibold ${modeInfo.badge}`}>
          Mode: {modeInfo.judul}
        </span>
      </div>

      {sp.auth === 'ok' && (
        <Pesan ok>Toko Shopee berhasil dihubungkan! Token OAuth sudah tersimpan di database dan siap sinkronisasi.</Pesan>
      )}
      {sp.auth === 'error' && (
        <Pesan ok={false}>{sp.msg || 'Gagal menghubungkan toko Shopee.'}</Pesan>
      )}
      {schemaBelumJalan && (
        <Pesan ok={false}>
          Tabel integrasi Shopee belum ditemukan di database. Jalankan file <span className="font-mono">supabase/tahap10_shopee.sql</span> di Supabase SQL Editor terlebih dahulu.
        </Pesan>
      )}

      {/* Ringkasan Status Mode & Koneksi */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
        <div className="bg-surface border border-divider p-4 border-l-[6px] border-l-accent">
          <p className="font-condensed uppercase text-[11px] tracking-wider text-secondary">Status Lingkungan</p>
          <p className="font-condensed uppercase text-[16px] font-semibold mt-1">{modeInfo.judul}</p>
          <p className="text-[12px] text-secondary mt-1">{modeInfo.deskripsi}</p>
        </div>

        <div className="bg-surface border border-divider p-4 border-l-[6px] border-l-primary">
          <p className="font-condensed uppercase text-[11px] tracking-wider text-secondary">Kredensial &amp; OAuth</p>
          {cfgStatus.env === 'mock' ? (
            <p className="text-[13px] mt-1">Siap dites langsung tanpa API key Shopee.</p>
          ) : (
            <div className="text-[13px] mt-1 flex flex-col gap-1">
              <p>
                Partner ID:{' '}
                <span className="font-mono">{cfgStatus.hasPartnerCreds ? cfgStatus.partnerId : 'Belum diisi'}</span>
              </p>
              <p>
                Koneksi Toko:{' '}
                <span className={`font-semibold ${tokenInfo.connected ? 'text-primary' : 'text-danger'}`}>
                  {tokenInfo.connected ? `Terhubung (#${tokenInfo.shopId} · ${tokenInfo.source})` : 'Belum terhubung'}
                </span>
              </p>
              {tokenInfo.accessTokenExpiresAt && (
                <p className="text-[11px] text-secondary">Token aktif s/d {tanggalWaktu(tokenInfo.accessTokenExpiresAt)}</p>
              )}
            </div>
          )}
        </div>

        <div className="bg-surface border border-divider p-4 border-l-[6px] border-l-primary">
          <p className="font-condensed uppercase text-[11px] tracking-wider text-secondary">Aturan Sinkronisasi</p>
          <ul className="text-[12px] text-secondary mt-1 flex flex-col gap-0.5">
            <li>Pemicu: Status <span className="font-mono text-primary">{cfgStatus.targetStatus}</span></li>
            <li>Pelanggan: <span className="text-primary">Shopee Marketplace</span></li>
            <li>Dokumen: <span className="font-mono text-primary">INV/FKT-{cfgStatus.docSeries}</span> (Lunas)</li>
            <li>Harga: Harga aktual dari Shopee</li>
          </ul>
        </div>
      </section>

      {/* Panel Aksi Sinkronisasi */}
      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">
          Tarik Transaksi Shopee
        </h3>
        <ShopeeSyncPanel
          env={cfgStatus.env}
          isOwner={isOwner}
          canConnectOAuth={cfgStatus.hasPartnerCreds}
          isConnected={tokenInfo.connected}
        />
      </section>

      {/* Panel Pemetaan SKU */}
      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">
          Pemetaan SKU Shopee → Produk Lokal ({mappings.length})
        </h3>
        <SkuMappingPanel
          mappings={mappings}
          units={units}
          isOwner={isOwner}
          isMock={cfgStatus.env === 'mock'}
          mockSamples={MOCK_SAMPLE_SKUS}
        />
      </section>

      {/* Riwayat Sinkronisasi */}
      <section className="bg-surface border border-divider">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary p-4">
          Riwayat Sinkronisasi Terakhir
        </h3>
        <div className="overflow-x-auto">
          <Tabel heads={['Waktu', 'Mode & Pemicu', 'Status', 'Ringkasan', 'Catatan / SKU Tidak Cocok']}>
            {logs.length === 0 && <Kosong>Belum ada riwayat sinkronisasi Shopee.</Kosong>}
            {logs.map((log) => {
              const unmapped = Array.isArray(log.unmapped_skus) ? log.unmapped_skus : []
              return (
                <Baris key={log.id}>
                  <Sel label="Waktu" className="lg:whitespace-nowrap">
                    {tanggalWaktu(log.created_at)}
                    {log.profiles?.full_name && <p className="text-[11px] text-secondary">{log.profiles.full_name}</p>}
                  </Sel>
                  <Sel label="Mode & Pemicu" className="lg:whitespace-nowrap">
                    <span className="font-mono uppercase text-[12px]">{log.env}</span>
                    <p className="text-[11px] text-secondary capitalize">{log.trigger_type}</p>
                  </Sel>
                  <Sel label="Status">
                    <span className={`inline-block border px-2 py-0.5 text-[11px] font-condensed uppercase tracking-wider ${LOG_STATUS_CLS[log.status] ?? ''}`}>
                      {log.status}
                    </span>
                  </Sel>
                  <Sel label="Ringkasan" className="font-mono text-[12px] lg:whitespace-nowrap">
                    Ditarik: {log.fetched_count} · Masuk: {log.imported_count}
                    <p className="text-secondary">Duplikat: {log.skipped_count} · Gagal: {log.failed_count}</p>
                  </Sel>
                  <Sel label="Catatan / SKU Tidak Cocok" className="text-[12px]">
                    {log.error_message && <p className="text-danger">{log.error_message}</p>}
                    {unmapped.length > 0 && (
                      <div className="flex flex-col gap-0.5">
                        <p className="text-danger font-medium">SKU belum dipetakan:</p>
                        {unmapped.map((u, idx) => (
                          <p key={idx} className="font-mono text-[11px]">
                            {u.shopee_sku} <span className="font-sans text-secondary">(#{u.order_sn})</span>
                          </p>
                        ))}
                      </div>
                    )}
                    {!log.error_message && unmapped.length === 0 && <span className="text-secondary">Tidak ada catatan kendala.</span>}
                  </Sel>
                </Baris>
              )
            })}
          </Tabel>
        </div>
      </section>
    </div>
  )
}
