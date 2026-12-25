'use client'

import { useMemo, useState, useTransition } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { hapusMappingSkuAction, simpanMappingSkuAction } from '@/app/actions/shopee'
import SearchSelect from '@/components/SearchSelect'
import type { AksiHasil } from '@/lib/types'
import { btnPrimary, GalatField, inputCls, labelCls, Pesan } from '@/components/ui'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

export type SkuMappingItem = {
  id: string
  shopee_sku: string
  shopee_item_name: string | null
  product_unit_id: string
  qty_multiplier: number
  unitLabel: string
}

export type LocalUnitOption = {
  id: string
  label: string
  sublabel: string
}

export default function SkuMappingPanel({
  mappings,
  units,
  isOwner,
  isMock,
  mockSamples,
}: {
  mappings: SkuMappingItem[]
  units: LocalUnitOption[]
  isOwner: boolean
  isMock: boolean
  mockSamples: readonly { sku: string; contohNama: string }[]
}) {
  const [sku, setSku] = useState('')
  const [itemName, setItemName] = useState('')
  const [unitId, setUnitId] = useState('')
  const [multiplier, setMultiplier] = useState('1')
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const unitOpts = useMemo(
    () => units.map((u) => ({ value: u.id, label: u.label, sublabel: u.sublabel })),
    [units]
  )

  const simpan = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await simpanMappingSkuAction({
        shopee_sku: sku,
        shopee_item_name: itemName || undefined,
        product_unit_id: unitId,
        qty_multiplier: multiplier === '' ? undefined : Number(multiplier),
      })
      setHasil(r)
      if (r.ok) {
        setSku('')
        setItemName('')
        setUnitId('')
        setMultiplier('1')
      }
    })
  }

  const hapus = (id: string) => {
    setDeletingId(id)
    setHasil(null)
    startTransition(async () => {
      const r = await hapusMappingSkuAction({ id })
      setHasil(r)
      setDeletingId(null)
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {isMock && (
        <div className="border-l-4 border-accent bg-page p-3 text-[13px] flex flex-col gap-1.5">
          <p className="font-condensed uppercase text-[12px] tracking-wider font-semibold">
            SKU Simulasi (Mode Mock) — Klik untuk langsung isi form:
          </p>
          <div className="flex flex-wrap gap-2">
            {mockSamples.map((m) => (
              <button
                key={m.sku}
                type="button"
                disabled={!isOwner}
                onClick={() => {
                  setSku(m.sku)
                  setItemName(m.contohNama)
                }}
                className="border border-primary bg-surface px-2.5 py-1 text-[12px] font-mono hover:bg-primary hover:text-page disabled:opacity-60"
              >
                {m.sku}
              </button>
            ))}
          </div>
          <p className="text-[12px] text-secondary">
            Coba petakan <span className="font-mono">THM-57X30-DUS</span> (dan biarkan <span className="font-mono">SKU-BELUM-PETA</span> kosong)
            untuk melihat kedua skenario: pesanan masuk + potong stok sekaligus log peringatan SKU tidak cocok.
          </p>
        </div>
      )}

      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}

      {isOwner ? (
        <form onSubmit={simpan} className="border border-divider bg-page p-4 flex flex-col gap-3">
          <p className="font-condensed uppercase text-[12px] tracking-wider text-secondary">Tambah / perbarui pemetaan SKU</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className={labelCls}>Kode SKU Shopee (Model SKU / Item SKU)</label>
              <input
                className={`${inputCls} font-mono uppercase`}
                placeholder="mis. THM-57X30-DUS"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                disabled={pending}
              />
              <GalatField msgs={hasil?.errors?.shopee_sku} />
            </div>
            <div className="flex flex-col gap-1">
              <label className={labelCls}>Produk &amp; Satuan Lokal</label>
              <SearchSelect
                ariaLabel="Produk dan satuan lokal"
                options={unitOpts}
                value={unitId}
                onChange={setUnitId}
                placeholder="Pilih produk lokal…"
                searchPlaceholder="Cari produk lokal…"
                disabled={pending}
              />
              <GalatField msgs={hasil?.errors?.product_unit_id} />
            </div>
            <div className="flex flex-col gap-1">
              <label className={labelCls}>Catatan nama produk di Shopee (opsional)</label>
              <input
                className={inputCls}
                placeholder="mis. Thermal 57x30 Isi 100 Roll"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                disabled={pending}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className={labelCls}>Pengali qty per 1 unit Shopee</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                className={`${inputCls} font-mono text-right`}
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                disabled={pending}
              />
              <p className="text-[11px] text-secondary">Biarkan 1 jika 1 pcs/dus di Shopee = 1 satuan yang dipilih. Isi 2 jika paket bundling isi 2.</p>
              <GalatField msgs={hasil?.errors?.qty_multiplier} />
            </div>
          </div>
          <button type="submit" disabled={pending} className={`${btnPrimary} flex items-center justify-center gap-2 md:self-start`}>
            {pending && !deletingId && <Loader2 size={16} className="animate-spin" />} Simpan Pemetaan SKU
          </button>
        </form>
      ) : (
        <p className="text-[13px] text-secondary">Pemetaan SKU Shopee hanya dapat diubah oleh owner.</p>
      )}

      <div className="overflow-x-auto border border-divider">
        <Tabel heads={isOwner ? ['SKU Shopee', 'Produk Lokal', 'Pengali', 'Catatan', 'Aksi'] : ['SKU Shopee', 'Produk Lokal', 'Pengali', 'Catatan']}>
          {mappings.length === 0 && <Kosong>Belum ada pemetaan SKU Shopee. Tambahkan pemetaan di atas agar pesanan Shopee bisa dipotong stoknya.</Kosong>}
          {mappings.map((m) => (
            <Baris key={m.id}>
              <Sel label="SKU Shopee" className="font-mono font-semibold lg:whitespace-nowrap">{m.shopee_sku}</Sel>
              <Sel label="Produk Lokal">{m.unitLabel}</Sel>
              <Sel label="Pengali" className="font-mono lg:whitespace-nowrap">× {m.qty_multiplier}</Sel>
              <Sel label="Catatan" className="text-secondary text-[13px]">{m.shopee_item_name ?? '-'}</Sel>
              {isOwner && (
                <Sel label="Aksi">
                  <button
                    type="button"
                    disabled={pending && deletingId === m.id}
                    onClick={() => hapus(m.id)}
                    className="inline-flex items-center gap-1 border border-danger text-danger px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-danger hover:text-page disabled:opacity-60"
                  >
                    <Trash2 size={12} /> Hapus
                  </button>
                </Sel>
              )}
            </Baris>
          ))}
        </Tabel>
      </div>
    </div>
  )
}
