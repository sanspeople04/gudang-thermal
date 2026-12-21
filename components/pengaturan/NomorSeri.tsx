'use client'

import { useState, useTransition } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { aturNomorSeriAction, hapusSeriAction, resetSeriAction } from '@/app/actions/pengaturan'
import { formatNomor, normalisasiSeri, seriValid, type InfoSeri } from '@/lib/seri'
import type { AksiHasil } from '@/lib/types'
import { GalatField, inputCls, labelCls, Pesan } from '@/components/ui'

const btn = 'bg-primary text-page px-4 py-2 font-condensed uppercase text-[12px] tracking-wider flex items-center gap-2 disabled:opacity-60'
const btnLuar = 'border border-primary px-4 py-2 font-condensed uppercase text-[12px] tracking-wider disabled:opacity-60'

function BarisSeri({ info }: { info: InfoSeri }) {
  const [nilai, setNilai] = useState(String(info.berikut))
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [konfirmasi, setKonfirmasi] = useState<'none' | 'reset' | 'hapus'>('none')
  const [pending, startTransition] = useTransition()

  const angka = nilai === '' ? NaN : Number(nilai)
  const valid = Number.isInteger(angka) && angka >= 1
  const belumDipakai = info.berikut === 1 && info.epoch === 1

  const simpan = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => setHasil(await aturNomorSeriAction({ name: info.name, next: nilai === '' ? undefined : Number(nilai) })))
  }
  const reset = () => {
    setHasil(null)
    setKonfirmasi('none')
    startTransition(async () => setHasil(await resetSeriAction({ name: info.name })))
  }
  const hapus = () => {
    setHasil(null)
    setKonfirmasi('none')
    startTransition(async () => setHasil(await hapusSeriAction({ name: info.name })))
  }

  return (
    <div className="border border-divider bg-page p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className={labelCls}>
          Seri {info.name}
          {info.epoch > 1 && <span className="normal-case text-secondary"> (putaran ke-{info.epoch})</span>}
        </p>
        {belumDipakai && konfirmasi !== 'hapus' && (
          <button
            type="button"
            onClick={() => setKonfirmasi('hapus')}
            disabled={pending}
            aria-label={`Hapus seri ${info.name}`}
            className="text-danger hover:underline text-[11px] font-condensed uppercase inline-flex items-center gap-1"
          >
            <Trash2 size={12} /> Hapus
          </button>
        )}
      </div>

      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}

      <form onSubmit={simpan} className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-[140px]">
          <label className="text-[12px] text-secondary" htmlFor={`no-${info.name}`}>Nomor berikutnya</label>
          <input
            id={`no-${info.name}`}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            className={`${inputCls} font-mono text-right`}
            value={nilai}
            onChange={(e) => setNilai(e.target.value)}
            disabled={pending}
          />
        </div>
        <button type="submit" disabled={pending || !valid} className={btn}>
          {pending && <Loader2 size={14} className="animate-spin" />} Simpan
        </button>
      </form>
      <GalatField msgs={hasil?.errors?.next} />
      <p className="text-[12px] text-secondary">
        Penjualan berikutnya: <span className="font-mono">{valid ? formatNomor('INV', info.name, angka) : '-'}</span> dan{' '}
        <span className="font-mono">{valid ? formatNomor('FKT', info.name, angka) : '-'}</span>
      </p>

      {konfirmasi === 'reset' && (
        <div className="border-l-4 border-accent bg-surface px-3 py-2 flex flex-col gap-2">
          <p className="text-[13px]">
            Nomor seri {info.name} kembali ke <span className="font-mono">{formatNomor('INV', info.name, 1)}</span>. Dokumen lama tidak dihapus,
            tetapi nomornya akan sama dengan dokumen baru. Lanjutkan?
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={reset} disabled={pending} className={btn}>Ya, reset</button>
            <button type="button" onClick={() => setKonfirmasi('none')} disabled={pending} className={btnLuar}>Batal</button>
          </div>
        </div>
      )}

      {konfirmasi === 'hapus' && (
        <div className="border-l-4 border-danger bg-danger/10 px-3 py-2 flex flex-col gap-2">
          <p className="text-[13px] text-danger">Hapus seri {info.name} dari daftar? (Hanya seri yang belum dipakai yang bisa dihapus.)</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={hapus} disabled={pending} className="bg-danger text-page px-4 py-2 font-condensed uppercase text-[12px] tracking-wider">Ya, hapus</button>
            <button type="button" onClick={() => setKonfirmasi('none')} disabled={pending} className={btnLuar}>Batal</button>
          </div>
        </div>
      )}

      {konfirmasi === 'none' && (
        <div>
          <button type="button" onClick={() => setKonfirmasi('reset')} disabled={pending || info.berikut === 1} className={btnLuar}>
            Reset ke 0001
          </button>
        </div>
      )}
    </div>
  )
}

function TambahSeri() {
  const [nama, setNama] = useState('')
  const [nilai, setNilai] = useState('1')
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const norm = normalisasiSeri(nama)
  const angka = nilai === '' ? NaN : Number(nilai)
  const valid = seriValid(norm) && Number.isInteger(angka) && angka >= 1

  const tambah = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await aturNomorSeriAction({ name: nama, next: nilai === '' ? undefined : Number(nilai) })
      setHasil(r)
      if (r.ok) {
        setNama('')
        setNilai('1')
      }
    })
  }

  return (
    <form onSubmit={tambah} className="border border-dashed border-divider p-3 flex flex-col gap-2">
      <p className={labelCls}>Tambah seri baru</p>
      {hasil && <Pesan ok={hasil.ok}>{hasil.message}</Pesan>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-[140px]">
          <label className="text-[12px] text-secondary" htmlFor="seri-baru-nama">Nama seri</label>
          <input
            id="seri-baru-nama"
            className={`${inputCls} uppercase`}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            placeholder="mis. community"
            maxLength={40}
            autoComplete="off"
            disabled={pending}
          />
        </div>
        <div className="flex flex-col gap-1 w-[120px]">
          <label className="text-[12px] text-secondary" htmlFor="seri-baru-no">Mulai dari</label>
          <input
            id="seri-baru-no"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            className={`${inputCls} font-mono text-right`}
            value={nilai}
            onChange={(e) => setNilai(e.target.value)}
            disabled={pending}
          />
        </div>
        <button type="submit" disabled={pending || !valid} className={btn}>
          {pending && <Loader2 size={14} className="animate-spin" />} Tambah
        </button>
      </div>
      <GalatField msgs={hasil?.errors?.name ?? hasil?.errors?.next} />
      <p className="text-[12px] text-secondary">
        {valid ? (
          <>Nomor pertama: <span className="font-mono">{formatNomor('INV', norm, angka)}</span></>
        ) : (
          'Seri juga otomatis dibuat saat pertama kali diketik di form Stok Keluar.'
        )}
      </p>
    </form>
  )
}

export default function NomorSeri({ daftarSeri }: { daftarSeri: InfoSeri[] }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {daftarSeri.map((s) => (
          <BarisSeri key={`${s.name}-${s.berikut}-${s.epoch}`} info={s} />
        ))}
      </div>
      <TambahSeri />
    </div>
  )
}
