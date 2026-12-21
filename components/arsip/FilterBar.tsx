import Link from 'next/link'
import { Search } from 'lucide-react'

export default function FilterBar({
  tab,
  q,
  dari,
  sampai,
  placeholder,
  status = '',
  jenis = '',
  alasan = '',
}: {
  tab: string
  q: string
  dari: string
  sampai: string
  placeholder: string
  status?: string
  jenis?: string
  alasan?: string
}) {
  const cls = 'w-full min-w-0 bg-page border border-divider px-3 py-2 text-[14px] focus:outline-none focus:border-primary'
  const lbl = 'font-condensed uppercase text-[11px] tracking-wider'
  return (
    <form method="get" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value={tab} />
      <div className="flex flex-col gap-1 basis-full md:basis-auto md:flex-1 md:min-w-[200px]">
        <label className={lbl} htmlFor="f-q">Cari</label>
        <input id="f-q" name="q" defaultValue={q} placeholder={placeholder} className={cls} />
      </div>

      {tab === 'dokumen' && (
        <>
          <div className="flex flex-col gap-1 flex-1 sm:flex-none sm:w-36">
            <label className={lbl} htmlFor="f-jenis">Jenis</label>
            <select id="f-jenis" name="jenis" defaultValue={jenis} className={cls}>
              <option value="">Semua</option>
              <option value="invoice">Invoice</option>
              <option value="faktur">Faktur</option>
            </select>
          </div>
          <div className="flex flex-col gap-1 flex-1 sm:flex-none sm:w-40">
            <label className={lbl} htmlFor="f-status">Status</label>
            <select id="f-status" name="status" defaultValue={status} className={cls}>
              <option value="">Semua status</option>
              <option value="belum_lunas">Belum lunas</option>
              <option value="draft">Draft</option>
              <option value="terkirim">Terkirim</option>
              <option value="lunas">Lunas</option>
              <option value="dibatalkan">Dibatalkan</option>
              <option value="gagal_dibuat">Gagal dibuat</option>
            </select>
          </div>
        </>
      )}

      {tab === 'stok' && (
        <div className="flex flex-col gap-1 flex-1 sm:flex-none sm:w-40">
          <label className={lbl} htmlFor="f-alasan">Alasan</label>
          <select id="f-alasan" name="alasan" defaultValue={alasan} className={cls}>
            <option value="">Semua alasan</option>
            <option value="supplier">Supplier</option>
            <option value="penjualan">Penjualan</option>
            <option value="sampel">Sampel</option>
            <option value="retur">Retur</option>
            <option value="rusak">Rusak</option>
            <option value="opname">Opname</option>
          </select>
        </div>
      )}

      <div className="flex flex-col gap-1 flex-1 md:flex-none md:w-40">
        <label className={lbl} htmlFor="f-dari">Dari</label>
        <input id="f-dari" type="date" name="dari" defaultValue={dari} className={cls} />
      </div>
      <div className="flex flex-col gap-1 flex-1 md:flex-none md:w-40">
        <label className={lbl} htmlFor="f-sampai">Sampai</label>
        <input id="f-sampai" type="date" name="sampai" defaultValue={sampai} className={cls} />
      </div>
      <div className="flex gap-2">
        <button type="submit" className="bg-primary text-page px-4 py-2 font-condensed uppercase text-[13px] tracking-wider flex items-center gap-1">
          <Search size={14} /> Terapkan
        </button>
        <Link href={`/arsip?tab=${tab}`} className="border border-primary px-4 py-2 font-condensed uppercase text-[13px] tracking-wider">Reset</Link>
      </div>
    </form>
  )
}
