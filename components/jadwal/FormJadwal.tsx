'use client'

import { useMemo, useState, useTransition } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { buatJadwalAction } from '@/app/actions/jadwal'
import type { AksiHasil } from '@/lib/types'
import { btnPrimary, GalatField, inputCls, labelCls, Pesan } from '@/components/ui'
import SearchSelect from '@/components/SearchSelect'

type Row = { key: number; unitId: string; qty: string }

export default function FormJadwal({
  customers,
  units,
  hariIni,
}: {
  customers: { id: string; name: string }[]
  units: { id: string; label: string }[]
  hariIni: string
}) {
  const [customerId, setCustomerId] = useState('')
  const [tanggal, setTanggal] = useState(hariIni)
  const [note, setNote] = useState('')
  const [rows, setRows] = useState<Row[]>([{ key: 1, unitId: '', qty: '1' }])
  const [nextKey, setNextKey] = useState(2)
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const customerOpts = useMemo(() => customers.map((c) => ({ value: c.id, label: c.name })), [customers])
  const unitOpts = useMemo(() => units.map((u) => ({ value: u.id, label: u.label })), [units])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await buatJadwalAction({
        customer_id: customerId,
        delivery_date: tanggal,
        note: note || undefined,
        items: rows
          .filter((x) => x.unitId)
          .map((x) => ({ product_unit_id: x.unitId, qty: x.qty === '' ? undefined : Number(x.qty) })),
      })
      setHasil(r)
      if (r.ok) {
        setCustomerId('')
        setNote('')
        setRows([{ key: nextKey, unitId: '', qty: '1' }])
        setNextKey((k) => k + 1)
      }
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Pelanggan</label>
          <SearchSelect
            ariaLabel="Pelanggan"
            options={customerOpts}
            value={customerId}
            onChange={setCustomerId}
            placeholder="Pilih pelanggan…"
            searchPlaceholder="Cari nama pelanggan…"
            disabled={pending}
          />
          <GalatField msgs={hasil?.errors?.customer_id} />
        </div>
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Tanggal kirim</label>
          <input type="date" min={hariIni} className={inputCls} value={tanggal} onChange={(e) => setTanggal(e.target.value)} disabled={pending} />
          <GalatField msgs={hasil?.errors?.delivery_date} />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {rows.map((r) => (
          <div key={r.key} className="flex gap-2 items-start">
            <div className="flex-1 min-w-0">
              <SearchSelect
                ariaLabel="Produk"
                options={unitOpts}
                value={r.unitId}
                onChange={(val) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, unitId: val } : x)))}
                placeholder="Pilih produk…"
                searchPlaceholder="Cari nama produk…"
                disabled={pending}
              />
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              className={`${inputCls} w-24! font-mono text-right`}
              value={r.qty}
              onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, qty: e.target.value } : x)))}
              disabled={pending}
            />
            {rows.length > 1 && (
              <button
                type="button"
                aria-label="Hapus baris"
                className="p-2 text-secondary hover:text-danger"
                onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                disabled={pending}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))}
        <GalatField msgs={hasil?.errors?.items} />
        <button
          type="button"
          className="self-start flex items-center gap-1 text-[12px] font-condensed uppercase tracking-wider border border-primary px-3 py-1.5 hover:bg-primary hover:text-page"
          onClick={() => {
            setRows((rs) => [...rs, { key: nextKey, unitId: '', qty: '1' }])
            setNextKey((k) => k + 1)
          }}
          disabled={pending}
        >
          <Plus size={14} /> Tambah produk
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <label className={labelCls}>Catatan pengiriman (opsional)</label>
        <input
          className={inputCls}
          maxLength={250}
          placeholder="mis. Kirim pagi sebelum jam 10, hubungi satpam"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={pending}
        />
        <GalatField msgs={hasil?.errors?.note} />
      </div>

      <button type="submit" disabled={pending} className={`${btnPrimary} flex items-center justify-center gap-2 md:self-start`}>
        {pending && <Loader2 size={16} className="animate-spin" />} Simpan jadwal
      </button>
    </form>
  )
}
