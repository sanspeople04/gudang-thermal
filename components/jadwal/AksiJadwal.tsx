'use client'

import { useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { batalJadwalAction, prosesJadwalAction } from '@/app/actions/jadwal'
import { btnPrimary, inputCls, labelCls } from '@/components/ui'
import InputSeri from '@/components/transaksi/InputSeri'
import EditJadwal from '@/components/jadwal/EditJadwal'
import type { InfoSeri } from '@/lib/seri'

export default function AksiJadwal({
  id,
  customerId,
  deliveryDate,
  note,
  items,
  customers,
  units,
  daftarSeri,
}: {
  id: string
  customerId: string
  deliveryDate: string
  note: string
  items: { product_unit_id: string; qty: number }[]
  customers: { id: string; name: string }[]
  units: { id: string; label: string }[]
  daftarSeri: InfoSeri[]
}) {
  const [buka, setBuka] = useState<'none' | 'proses' | 'edit'>('none')
  const [konfirmBatal, setKonfirmBatal] = useState(false)
  const [saluran, setSaluran] = useState<'online' | 'offline'>('offline')
  const [catatan, setCatatan] = useState('')
  const [series, setSeries] = useState('')
  const [pesan, setPesan] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const proses = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await prosesJadwalAction({ id, saluran, catatan: catatan || undefined, series })
      if (r && !r.ok) setPesan(r.message)
    })
  }

  const batal = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await batalJadwalAction({ id })
      if (!r.ok) setPesan(r.message)
    })
  }

  const btn = 'border border-primary px-3 py-1.5 text-[11px] font-condensed uppercase tracking-wider hover:bg-primary hover:text-page disabled:opacity-60'

  return (
    <div className="flex flex-col gap-2 items-start w-full">
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          className={btn}
          onClick={() => {
            setBuka((v) => (v === 'proses' ? 'none' : 'proses'))
            setKonfirmBatal(false)
          }}
          disabled={pending}
        >
          Proses
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            setBuka((v) => (v === 'edit' ? 'none' : 'edit'))
            setKonfirmBatal(false)
          }}
          disabled={pending}
        >
          Ubah
        </button>
        {!konfirmBatal ? (
          <button
            type="button"
            className={`${btn} border-danger text-danger hover:bg-danger`}
            onClick={() => {
              setKonfirmBatal(true)
              setBuka('none')
            }}
            disabled={pending}
          >
            Batalkan
          </button>
        ) : (
          <>
            <button type="button" className={`${btn} border-danger bg-danger text-page`} onClick={batal} disabled={pending}>
              Ya, batalkan
            </button>
            <button type="button" className={btn} onClick={() => setKonfirmBatal(false)} disabled={pending}>
              Tidak
            </button>
          </>
        )}
      </div>

      {buka === 'proses' && (
        <div className="border border-divider bg-surface p-3 flex flex-col gap-3 w-full max-w-md">
          <p className="text-[12px] text-secondary">
            Memproses akan membuat penjualan, mengurangi stok, dan membuat invoice serta faktur otomatis.
          </p>
          <div className="flex flex-col gap-1">
            <label className={labelCls}>Saluran</label>
            <select
              className={inputCls}
              value={saluran}
              onChange={(e) => setSaluran(e.target.value as 'online' | 'offline')}
              disabled={pending}
            >
              <option value="offline">Offline</option>
              <option value="online">Online</option>
            </select>
          </div>
          <InputSeri value={series} onChange={setSeries} daftarSeri={daftarSeri} disabled={pending} ringkas />
          <input
            className={inputCls}
            placeholder="Catatan saluran (opsional)"
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            disabled={pending}
            maxLength={200}
          />
          <button type="button" className={`${btnPrimary} flex items-center justify-center gap-2`} onClick={proses} disabled={pending}>
            {pending && <Loader2 size={16} className="animate-spin" />} Proses dan kurangi stok
          </button>
        </div>
      )}

      {buka === 'edit' && (
        <EditJadwal
          id={id}
          awalCustomerId={customerId}
          awalTanggal={deliveryDate}
          awalNote={note}
          awalItems={items}
          customers={customers}
          units={units}
          onSelesai={() => setBuka('none')}
        />
      )}

      {pesan && <p className="text-[12px] text-danger max-w-md">{pesan}</p>}
    </div>
  )
}
