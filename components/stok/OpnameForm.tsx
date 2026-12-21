'use client'

import { useMemo, useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { catatOpnameAction } from '@/app/actions/stok'
import type { AksiHasil } from '@/lib/types'
import { btnPrimary, GalatField, inputCls, labelCls, Pesan } from '@/components/ui'
import SearchSelect from '@/components/SearchSelect'

export type OpnameProduct = { id: string; name: string; baseUnit: string; currentStock: number }

export default function OpnameForm({
  products,
  fixedProduct,
}: {
  products?: OpnameProduct[]
  fixedProduct?: OpnameProduct
}) {
  const [productId, setProductId] = useState(fixedProduct?.id ?? '')
  const [actual, setActual] = useState('')
  const [note, setNote] = useState('')
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const selected = fixedProduct ?? products?.find((p) => p.id === productId) ?? null
  const opts = useMemo(
    () =>
      (products ?? []).map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `Stok sistem: ${p.currentStock.toLocaleString('id-ID')} ${p.baseUnit}`,
      })),
    [products]
  )

  const angkaFisik = actual === '' ? null : Number(actual)
  const selisih =
    selected && angkaFisik !== null && Number.isInteger(angkaFisik) && angkaFisik >= 0
      ? angkaFisik - selected.currentStock
      : null

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await catatOpnameAction({
        product_id: fixedProduct ? fixedProduct.id : productId,
        actual_stock: actual === '' ? undefined : Number(actual),
        note,
      })
      setHasil(r)
      if (r.ok) {
        setActual('')
        setNote('')
      }
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}

      {!fixedProduct && (
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Produk</label>
          <SearchSelect
            ariaLabel="Produk untuk opname"
            options={opts}
            value={productId}
            onChange={setProductId}
            placeholder="Pilih produk…"
            searchPlaceholder="Cari nama produk…"
            disabled={pending}
          />
          <GalatField msgs={hasil?.errors?.product_id} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Stok fisik hasil hitung ({selected?.baseUnit ?? 'satuan dasar'})</label>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            placeholder={selected ? `Saat ini: ${selected.currentStock}` : '0'}
            className={`${inputCls} font-mono text-right`}
            value={actual}
            onChange={(e) => setActual(e.target.value)}
            disabled={pending || !selected}
          />
          <GalatField msgs={hasil?.errors?.actual_stock} />
        </div>
        <div className="flex flex-col gap-1 justify-center">
          <span className={labelCls}>Selisih penyesuaian</span>
          <div className="bg-page border border-divider px-3 py-2 font-mono text-[14px]">
            {selisih === null ? (
              <span className="text-secondary">—</span>
            ) : selisih === 0 ? (
              <span className="text-secondary">0 (sesuai)</span>
            ) : (
              <span className={selisih < 0 ? 'text-danger font-semibold' : 'text-primary font-semibold'}>
                {selisih > 0 ? '+' : ''}
                {selisih.toLocaleString('id-ID')} {selected?.baseUnit}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className={labelCls}>Alasan / catatan opname (wajib)</label>
        <input
          type="text"
          maxLength={200}
          placeholder="mis. Hasil hitung fisik rak gudang akhir bulan"
          className={inputCls}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={pending}
        />
        <GalatField msgs={hasil?.errors?.note} />
      </div>

      <button
        type="submit"
        disabled={pending || !selected || selisih === null || selisih === 0}
        className={`${btnPrimary} flex items-center justify-center gap-2 md:self-start`}
      >
        {pending && <Loader2 size={16} className="animate-spin" />} Simpan penyesuaian opname
      </button>
    </form>
  )
}
