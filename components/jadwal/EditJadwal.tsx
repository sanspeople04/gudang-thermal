'use client'

import { useMemo, useState, useTransition } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { ubahJadwalAction } from '@/app/actions/jadwal'
import type { AksiHasil } from '@/lib/types'
import { btnPrimary, GalatField, inputCls, labelCls, Pesan } from '@/components/ui'
import SearchSelect from '@/components/SearchSelect'

type Row = { key: number; unitId: string; qty: string }

export default function EditJadwal({
  id,
  awalCustomerId,
  awalTanggal,
  awalNote,
  awalItems,
  customers,
  units,
  onSelesai,
}: {
  id: string
  awalCustomerId: string
  awalTanggal: string
  awalNote: string
  awalItems: { product_unit_id: string; qty: number }[]
  customers: { id: string; name: string }[]
  units: { id: string; label: string }[]
  onSelesai: () => void
}) {
  const [customerId, setCustomerId] = useState(awalCustomerId)
  const [tanggal, setTanggal] = useState(awalTanggal)
  const [note, setNote] = useState(awalNote)
  const [rows, setRows] = useState<Row[]>(
    awalItems.length
      ? awalItems.map((it, idx) => ({ key: idx + 1, unitId: it.product_unit_id, qty: String(it.qty) }))
      : [{ key: 1, unitId: '', qty: '1' }]
  )
  const [nextKey, setNextKey] = useState(awalItems.length + 2)
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const customerOpts = useMemo(() => customers.map((c) => ({ value: c.id, label: c.name })), [customers])
  const unitOpts = useMemo(() => units.map((u) => ({ value: u.id, label: u.label })), [units])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await ubahJadwalAction({
        id,
        customer_id: customerId,
        delivery_date: tanggal,
        note: note || undefined,
        items: rows
          .filter((x) => x.unitId)
          .map((x) => ({ product_unit_id: x.unitId, qty: x.qty === '' ? undefined : Number(x.qty) })),
      })
      setHasil(r)
      if (r.ok) onSelesai()
    })
  }

  return (
    <form onSubmit={submit} className="border border-divider bg-surface p-3 flex flex-col gap-3 w-full">
      <p className="font-condensed uppercase text-[12px] tracking-wider border-b border-divider pb-1">Ubah jadwal kirim</p>
      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Pelanggan</label>
          <SearchSelect
            ariaLabel="Pelanggan"
            options={customerOpts}
            value={customerId}
            onChange={setCustomerId}
            placeholder="Pilih pelanggan…"
            disabled={pending}
          />
          <GalatField msgs={hasil?.errors?.customer_id} />
        </div>
        <div className="flex flex-col gap-1">
          <label className={labelCls}>Tanggal kirim</label>
          <input type="date" className={inputCls} value={tanggal} onChange={(e) => setTanggal(e.target.value)} disabled={pending} />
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
          className="self-start flex items-center gap-1 text-[11px] font-condensed uppercase tracking-wider border border-primary px-2.5 py-1 hover:bg-primary hover:text-page"
          onClick={() => {
            setRows((rs) => [...rs, { key: nextKey, unitId: '', qty: '1' }])
            setNextKey((k) => k + 1)
          }}
          disabled={pending}
        >
          <Plus size={13} /> Tambah produk
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <label className={labelCls}>Catatan pengiriman (opsional)</label>
        <input className={inputCls} maxLength={250} value={note} onChange={(e) => setNote(e.target.value)} disabled={pending} />
      </div>

      <div className="flex gap-2 flex-wrap">
        <button type="submit" disabled={pending} className={`${btnPrimary} !py-2 !text-[12px] flex items-center gap-2`}>
          {pending && <Loader2 size={14} className="animate-spin" />} Simpan perubahan
        </button>
        <button
          type="button"
          onClick={onSelesai}
          disabled={pending}
          className="border border-primary px-3 py-2 text-[12px] font-condensed uppercase tracking-wider"
        >
          Batal
        </button>
      </div>
    </form>
  )
}
