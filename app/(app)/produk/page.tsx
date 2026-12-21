import Link from 'next/link'
import { Package } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { bersihkanCari, rupiah } from '@/lib/format'
import FormProduk from '@/components/produk/FormProduk'
import HapusProduk from '@/components/produk/HapusProduk'
import Pagination from '@/components/Pagination'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type Row = {
  id: string
  name: string
  type: string
  base_unit: string
  buy_price: number
  current_stock: number
  min_stock: number
  is_active: boolean
  product_units: { unit_name: string; base_qty_multiplier: number; sell_price: number; is_active: boolean }[]
}

const UKURAN = 25

export default async function ProdukPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; jenis?: string; nonaktif?: string; page?: string }>
}) {
  await requireRole(['owner'])
  const sp = await searchParams
  const q = bersihkanCari(sp.q)
  const jenis = ['thermal', 'stiker', 'sampel'].includes(sp.jenis ?? '') ? (sp.jenis as string) : ''
  const tampilNonaktif = sp.nonaktif === '1'
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const from = (page - 1) * UKURAN
  const to = from + UKURAN - 1

  const supabase = await createClient()
  let query = supabase
    .from('products')
    .select('id, name, type, base_unit, buy_price, current_stock, min_stock, is_active, product_units(unit_name, base_qty_multiplier, sell_price, is_active)', { count: 'exact' })
    .order('name')

  if (!tampilNonaktif) query = query.eq('is_active', true)
  if (jenis) query = query.eq('type', jenis)
  if (q) query = query.ilike('name', `%${q}%`)

  const { data, count } = await query.range(from, to)
  const rows = (data ?? []) as unknown as Row[]
  const total = count ?? 0

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div className="border-b border-divider pb-4">
        <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2"><Package size={24} /> Produk</h2>
        <p className="text-[13px] text-secondary mt-1">Hanya owner. Harga jual, satuan, stock opname, dan kartu stok per produk diatur di sini.</p>
      </div>

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Tambah produk baru</h3>
        <FormProduk />
      </section>

      <section className="bg-surface border border-divider">
        <div className="p-4 border-b-2 border-primary flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <h3 className="font-condensed uppercase text-[14px] tracking-wider">Daftar produk</h3>
          <form method="get" className="flex gap-2 items-center flex-wrap">
            <input name="q" defaultValue={q} placeholder="Cari nama produk…" className="bg-page border border-divider px-3 py-1.5 text-[14px]" />
            <select name="jenis" defaultValue={jenis} className="bg-page border border-divider px-3 py-1.5 text-[14px]">
              <option value="">Semua jenis</option>
              <option value="thermal">Thermal</option>
              <option value="stiker">Stiker</option>
              <option value="sampel">Sampel</option>
            </select>
            <label className="text-[13px] flex items-center gap-1">
              <input type="checkbox" name="nonaktif" value="1" defaultChecked={tampilNonaktif} /> tampilkan nonaktif
            </label>
            <button className="bg-primary text-page px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider">Terapkan</button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <Tabel heads={['Produk', 'Stok', 'Harga beli', 'Satuan jual', 'Aksi']}>
            {rows.length === 0 && <Kosong>Belum ada produk yang cocok.</Kosong>}
            {rows.map((p) => {
              const menipis = p.min_stock > 0 && p.current_stock <= p.min_stock
              return (
                <Baris key={p.id}>
                  <Sel label="Produk">
                    {p.name}
                    <p className="text-[12px] text-secondary capitalize">{p.type}</p>
                    {!p.is_active && <span className="text-[11px] border border-divider px-1.5 py-0.5 text-secondary uppercase">nonaktif</span>}
                  </Sel>
                  <Sel label="Stok" className={`font-mono lg:whitespace-nowrap ${menipis ? 'text-danger' : ''}`}>
                    {p.current_stock.toLocaleString('id-ID')} {p.base_unit}
                    {menipis && <p className="text-[11px] font-sans">menipis (min. {p.min_stock.toLocaleString('id-ID')})</p>}
                  </Sel>
                  <Sel label="Harga beli" className="font-mono lg:whitespace-nowrap">{rupiah(p.buy_price)}/{p.base_unit}</Sel>
                  <Sel label="Satuan jual">
                    {p.product_units.map((u, i) => (
                      <p key={i} className={`text-[13px] ${!u.is_active ? 'line-through text-secondary' : ''}`}>
                        {u.unit_name}{u.base_qty_multiplier > 1 ? ` (isi ${u.base_qty_multiplier})` : ''} · <span className="font-mono">{rupiah(u.sell_price)}</span>
                      </p>
                    ))}
                  </Sel>
                  <Sel label="Aksi">
                    <div className="flex gap-2 items-start flex-wrap">
                      <Link href={`/produk/${p.id}`} className="border border-primary px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-primary hover:text-page">
                        Ubah
                      </Link>
                      <HapusProduk id={p.id} />
                    </div>
                  </Sel>
                </Baris>
              )
            })}
          </Tabel>
        </div>
      </section>

      <Pagination
        basePath="/produk"
        page={page}
        total={total}
        size={UKURAN}
        params={{ q: q || undefined, jenis: jenis || undefined, nonaktif: tampilNonaktif ? '1' : undefined }}
      />
    </div>
  )
}
