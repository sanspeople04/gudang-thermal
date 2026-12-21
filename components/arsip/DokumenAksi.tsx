'use client'

import { useState, useTransition } from 'react'
import { Download, Eye, MessageCircle, RefreshCw } from 'lucide-react'
import { buatUlangPdfAction, ubahStatusDokumenAction } from '@/app/actions/dokumen'
import { batalkanTransaksiAction } from '@/app/actions/transaksi'
import KirimWaPanel from '@/components/arsip/KirimWaPanel'

type Status = 'draft' | 'terkirim' | 'lunas' | 'dibatalkan' | 'gagal_dibuat'
type Metode = 'transfer' | 'tunai' | 'qris' | 'lainnya'

export type DokumenAksiProps = {
  id: string
  saleId: string | null
  status: Status
  isOwner: boolean
  hasFile: boolean
  tipe: 'invoice' | 'faktur'
  nomor: string
  total: number
  pelangganNama: string
  pelangganId: string | null
  phone: string | null
  usahaName: string
}

const btn = 'inline-flex items-center gap-1 border border-primary px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-primary hover:text-page disabled:opacity-60'

export default function DokumenAksi(p: DokumenAksiProps) {
  const [pending, startTransition] = useTransition()
  const [pesan, setPesan] = useState<string | null>(null)
  const [panel, setPanel] = useState<'none' | 'lunas' | 'batal' | 'wa'>('none')
  const [metode, setMetode] = useState<Metode>('transfer')
  const [alasan, setAlasan] = useState('')

  const dibatalkan = p.status === 'dibatalkan'
  const final = p.status === 'lunas' || dibatalkan

  const tandaiTerkirim = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await ubahStatusDokumenAction({ id: p.id, status: 'terkirim' })
      if (!r.ok) setPesan(r.message)
    })
  }

  const tandaiLunas = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await ubahStatusDokumenAction({ id: p.id, status: 'lunas', payment_method: metode })
      if (!r.ok) setPesan(r.message)
      else setPanel('none')
    })
  }

  const batalkan = () => {
    setPesan(null)
    startTransition(async () => {
      // Jika terhubung dengan penjualan, batalkan transaksinya sekalian agar stok kembali & INV+FKT ikut batal
      const r = p.saleId
        ? await batalkanTransaksiAction({ id: p.saleId, reason: alasan.trim() })
        : await ubahStatusDokumenAction({ id: p.id, status: 'dibatalkan', reason: alasan.trim() })
      if (!r.ok) setPesan(r.message)
      else setPanel('none')
    })
  }

  const buatUlang = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await buatUlangPdfAction({ id: p.id })
      if (!r.ok) setPesan(r.message)
    })
  }

  return (
    <div className="flex flex-col gap-1.5 items-start">
      <div className="flex flex-wrap gap-1">
        {p.hasFile && (
          <>
            <a className={btn} href={`/api/dokumen/${p.id}/pdf`}><Download size={12} /> Unduh</a>
            <a className={btn} href={`/api/dokumen/${p.id}/pdf?inline=1`} target="_blank" rel="noreferrer"><Eye size={12} /> Lihat</a>
          </>
        )}
        {!dibatalkan && (
          <button type="button" className={btn} disabled={pending} onClick={buatUlang}>
            <RefreshCw size={12} className={pending ? 'animate-spin' : ''} /> {p.hasFile ? 'Buat ulang' : 'Buat PDF'}
          </button>
        )}
        {p.hasFile && !dibatalkan && (
          <button type="button" className={btn} onClick={() => setPanel((v) => (v === 'wa' ? 'none' : 'wa'))}>
            <MessageCircle size={12} /> Kirim WA
          </button>
        )}
      </div>

      {!final && (
        <div className="flex flex-wrap gap-1">
          {p.status === 'draft' && (
            <button type="button" className={btn} disabled={pending} onClick={tandaiTerkirim}>
              Tandai terkirim
            </button>
          )}
          {p.isOwner && (
            <button
              type="button"
              className={btn}
              disabled={pending}
              onClick={() => setPanel((v) => (v === 'lunas' ? 'none' : 'lunas'))}
            >
              Lunas
            </button>
          )}
          {p.isOwner && (
            <button
              type="button"
              className={`${btn} !border-danger !text-danger hover:!bg-danger hover:!text-page`}
              disabled={pending}
              onClick={() => setPanel((v) => (v === 'batal' ? 'none' : 'batal'))}
            >
              Batalkan
            </button>
          )}
        </div>
      )}

      {panel === 'lunas' && (
        <div className="border border-divider bg-page p-2 flex flex-col gap-1.5 max-w-[240px]">
          <p className="text-[11px] text-secondary">Invoice &amp; faktur dari transaksi ini akan otomatis ditandai lunas.</p>
          <div className="flex gap-1 items-center">
            <select
              aria-label="Metode pembayaran"
              value={metode}
              onChange={(e) => setMetode(e.target.value as Metode)}
              className="border border-divider bg-surface px-2 py-1 text-[12px]"
              disabled={pending}
            >
              <option value="transfer">Transfer</option>
              <option value="tunai">Tunai</option>
              <option value="qris">QRIS</option>
              <option value="lainnya">Lainnya</option>
            </select>
            <button type="button" className={btn} disabled={pending} onClick={tandaiLunas}>
              Simpan
            </button>
          </div>
        </div>
      )}

      {panel === 'batal' && (
        <div className="border border-divider bg-page p-2 flex flex-col gap-1.5 max-w-[260px]">
          <p className="text-[11px] text-danger">
            {p.saleId
              ? 'Membatalkan akan mengembalikan stok dan membatalkan invoice serta faktur transaksi ini.'
              : 'Dokumen yang dibatalkan tidak bisa diubah lagi.'}
          </p>
          <div className="flex gap-1 items-center">
            <input
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Alasan (min 3 huruf)"
              maxLength={200}
              className="border border-divider bg-surface px-2 py-1 text-[12px] w-40"
            />
            <button type="button" className={btn} disabled={pending || alasan.trim().length < 3} onClick={batalkan}>
              Ya
            </button>
          </div>
        </div>
      )}

      {panel === 'wa' && (
        <KirimWaPanel
          id={p.id}
          tipe={p.tipe}
          nomor={p.nomor}
          total={p.total}
          pelangganNama={p.pelangganNama}
          pelangganId={p.pelangganId}
          phone={p.phone}
          usahaName={p.usahaName}
          onTutup={() => setPanel('none')}
        />
      )}
      {pesan && <p className="text-[11px] text-danger max-w-[240px]">{pesan}</p>}
    </div>
  )
}
