import Link from 'next/link'
import { Wallet } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { bersihkanCari, hariIniJakarta, rupiah, tanggal } from '@/lib/format'
import { KATEGORI_BIAYA, labelKategori } from '@/lib/biaya'
import { tanggalValid } from '@/lib/laporan'
import FormBiaya from '@/components/biaya/FormBiaya'
import EditBiaya from '@/components/biaya/EditBiaya'
import HapusBiaya from '@/components/biaya/HapusBiaya'
import Pagination from '@/components/Pagination'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type Row = { id: string; tanggal: string; kategori: string; keterangan: string | null; jumlah: number }
const UKURAN = 25

export default async function BiayaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kategori?: string; dari?: string; sampai?: string; page?: string }>
}) {
  await requireRole(['owner'])
  const sp = await searchParams
  const q = bersihkanCari(sp.q)
  const kategori = KATEGORI_BIAYA.some((k) => k.value === sp.kategori) ? (sp.kategori as string) : ''
  const dari = tanggalValid(sp.dari) ?? ''
  const sampai = tanggalValid(sp.sampai) ?? ''
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const from = (page - 1) * UKURAN
  const to = from + UKURAN - 1
  const hariIni = hariIniJakarta()

  const supabase = await createClient()
  let qb = supabase
    .from('expenses')
    .select('id, tanggal, kategori, keterangan, jumlah', { count: 'exact' })
    .order('tanggal', { ascending: false })
    .order('created_at', { ascending: false })

  if (kategori) qb = qb.eq('kategori', kategori)
  if (dari) qb = qb.gte('tanggal', dari)
  if (sampai) qb = qb.lte('tanggal', sampai)
  if (q) qb = qb.ilike('keterangan', `%${q}%`)

  const { data, count } = await qb.range(from, to)
  const rows = (data ?? []) as Row[]
  const totalCount = count ?? 0
  const totalHalaman = rows.reduce((a, r) => a + Number(r.jumlah), 0)

  const cls = 'bg-page border border-divider px-3 py-1.5 text-[14px]'

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div className="border-b border-divider pb-4">
        <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2"><Wallet size={24} /> Biaya Operasional</h2>
        <p className="text-[13px] text-secondary mt-1">Hanya owner. Belanja stok dari supplier tidak dicatat di sini, cukup lewat Stok Masuk. Biaya ini ikut dihitung di Laporan.</p>
      </div>

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Catat biaya</h3>
        <FormBiaya hariIni={hariIni} />
      </section>

      <section className="bg-surface border border-divider">
        <div className="p-4 border-b-2 border-primary flex flex-col gap-3">
          <div className="flex justify-between gap-3 flex-wrap items-center">
            <h3 className="font-condensed uppercase text-[14px] tracking-wider">Daftar biaya operasional</h3>
            <p className="font-mono text-[14px]">Total halaman ini: {rupiah(totalHalaman)}</p>
          </div>
          <form method="get" className="flex flex-wrap gap-2 items-end">
            <input name="q" defaultValue={q} placeholder="Cari keterangan…" className={cls} />
            <select name="kategori" defaultValue={kategori} className={cls}>
              <option value="">Semua kategori</option>
              {KATEGORI_BIAYA.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
            <input type="date" name="dari" defaultValue={dari} className={cls} aria-label="Dari tanggal" />
            <input type="date" name="sampai" defaultValue={sampai} className={cls} aria-label="Sampai tanggal" />
            <button className="bg-primary text-page px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider">Terapkan</button>
            <Link href="/biaya" className="border border-primary px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider">Reset</Link>
          </form>
        </div>
        <div className="overflow-x-auto">
          <Tabel heads={['Tanggal', 'Kategori', 'Keterangan', 'Jumlah', 'Aksi']} kanan={[3]}>
            {rows.length === 0 && <Kosong>Belum ada biaya tercatat.</Kosong>}
            {rows.map((r) => (
              <Baris key={r.id}>
                <Sel label="Tanggal" className="lg:whitespace-nowrap">{tanggal(r.tanggal)}</Sel>
                <Sel label="Kategori">{labelKategori(r.kategori)}</Sel>
                <Sel label="Keterangan" className="text-secondary">{r.keterangan ?? '-'}</Sel>
                <Sel label="Jumlah" className="font-mono lg:text-right lg:whitespace-nowrap">{rupiah(r.jumlah)}</Sel>
                <Sel label="Aksi">
                  <div className="flex gap-1.5 items-start flex-wrap">
                    <EditBiaya row={r} hariIni={hariIni} />
                    <HapusBiaya id={r.id} />
                  </div>
                </Sel>
              </Baris>
            ))}
          </Tabel>
        </div>
      </section>

      <Pagination
        basePath="/biaya"
        page={page}
        total={totalCount}
        size={UKURAN}
        params={{ q: q || undefined, kategori: kategori || undefined, dari: dari || undefined, sampai: sampai || undefined }}
      />
    </div>
  )
}
