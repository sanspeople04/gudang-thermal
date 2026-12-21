'use client'

import { useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { ubahBiayaAction } from '@/app/actions/biaya'
import { KATEGORI_BIAYA } from '@/lib/biaya'
import type { AksiHasil } from '@/lib/types'
import { inputCls, labelCls, Pesan } from '@/components/ui'

export default function EditBiaya({
  row,
  hariIni,
}: {
  row: { id: string; tanggal: string; kategori: string; keterangan: string | null; jumlah: number }
  hariIni: string
}) {
  const [buka, setBuka] = useState(false)
  const [tanggal, setTanggal] = useState(row.tanggal)
  const [kategori, setKategori] = useState(row.kategori)
  const [jumlah, setJumlah] = useState(String(row.jumlah))
  const [keterangan, setKeterangan] = useState(row.keterangan ?? '')
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const simpan = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await ubahBiayaAction({
        id: row.id,
        tanggal,
        kategori,
        keterangan: keterangan || undefined,
        jumlah: jumlah === '' ? undefined : Number(jumlah),
      })
      setHasil(r)
      if (r.ok) setBuka(false)
    })
  }

  return (
    <div className="flex flex-col gap-2 items-start">
      <button
        type="button"
        onClick={() => {
          setBuka((v) => !v)
          setHasil(null)
        }}
        className="border border-primary px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-primary hover:text-page"
      >
        {buka ? 'Tutup' : 'Ubah'}
      </button>

      {buka && (
        <form onSubmit={simpan} className="border border-divider bg-page p-3 flex flex-col gap-2 w-full min-w-[260px] max-w-md">
          {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-0.5">
              <label className={labelCls}>Tanggal</label>
              <input type="date" max={hariIni} className={inputCls} value={tanggal} onChange={(e) => setTanggal(e.target.value)} disabled={pending} />
            </div>
            <div className="flex flex-col gap-0.5">
              <label className={labelCls}>Kategori</label>
              <select className={inputCls} value={kategori} onChange={(e) => setKategori(e.target.value)} disabled={pending}>
                {KATEGORI_BIAYA.map((k) => (
                  <option key={k.value} value={k.value}>{k.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-0.5">
            <label className={labelCls}>Jumlah (Rp)</label>
            <input type="number" inputMode="numeric" min={1} className={`${inputCls} font-mono text-right`} value={jumlah} onChange={(e) => setJumlah(e.target.value)} disabled={pending} />
          </div>
          <div className="flex flex-col gap-0.5">
            <label className={labelCls}>Keterangan</label>
            <input className={inputCls} maxLength={200} value={keterangan} onChange={(e) => setKeterangan(e.target.value)} disabled={pending} />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="bg-primary text-page px-3 py-1.5 text-[11px] font-condensed uppercase tracking-wider flex items-center gap-1 disabled:opacity-60">
              {pending && <Loader2 size={12} className="animate-spin" />} Simpan
            </button>
            <button type="button" onClick={() => setBuka(false)} disabled={pending} className="border border-primary px-3 py-1.5 text-[11px] font-condensed uppercase">
              Batal
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
