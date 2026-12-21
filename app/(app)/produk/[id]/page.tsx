import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { ambilKartuStok } from '@/lib/laporan'
import { rupiah, tanggalWaktu } from '@/lib/format'
import ProdukEditor from '@/components/produk/ProdukEditor'
import OpnameForm from '@/components/stok/OpnameForm'
import BatalStok from '@/components/stok/BatalStok'
import Pagination from '@/components/Pagination'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type P = {
  id: string
  name: string
  type: 'thermal' | 'stiker' | 'sampel'
  base_unit: string
  buy_price: number
  min_stock: number
  is_active: boolean
  current_stock: number
}
type U = { id: string; unit_name: string; base_qty_multiplier: number; sell_price: number; is_active: boolean }

const ALASAN: Record<string, string> = {
  supplier: 'Supplier',
  penjualan: 'Penjualan',
  sampel: 'Sampel',
  rusak: 'Rusak',
  retur: 'Retur',
  opname: 'Opname',
}
const UKURAN = 20

export default async function UbahProdukPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ page?: string }>
}) {
  await requireRole(['owner'])
  const { id } = await params
  const sp = await searchParams
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const offset = (page - 1) * UKURAN
  const supabase = await createClient()

  const [pRes, uRes, kartuRes] = await Promise.all([
    supabase.from('products').select('id, name, type, base_unit, buy_price, min_stock, is_active, current_stock').eq('id', id).maybeSingle(),
    supabase.from('product_units').select('id, unit_name, base_qty_multiplier, sell_price, is_active').eq('product_id', id).order('base_qty_multiplier'),
    ambilKartuStok(id, UKURAN, offset),
  ])
  const p = pRes.data as P | null
  if (!p) notFound()
  const satuan = ((uRes.data ?? []) as U[]).map((u) => ({
    id: u.id,
    unit_name: u.unit_name,
    multiplier: u.base_qty_multiplier,
    sell_price: u.sell_price,
    is_active: u.is_active,
  }))
  const kartu = kartuRes.data

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div className="border-b border-divider pb-4">
        <Link href="/produk" className="text-[12px] font-condensed uppercase tracking-wider inline-flex items-center gap-1 min-h-11 -ml-1 px-1 text-secondary hover:text-primary">
          <ArrowLeft size={14} /> Kembali
        </Link>
        <h2 className="font-condensed uppercase text-2xl tracking-wider">{p.name}</h2>
      </div>

      <ProdukEditor produk={p} satuan={satuan} />

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Stock Opname (Penyesuaian Stok Fisik)</h3>
        <p className="text-[13px] text-secondary mb-4">
          Masukkan jumlah stok fisik hasil hitung gudang saat ini. Sistem akan otomatis mencatat selisih (+ atau -) ke Kartu Stok.
        </p>
        <OpnameForm fixedProduct={{ id: p.id, name: p.name, baseUnit: p.base_unit, currentStock: p.current_stock }} />
      </section>

      <section className="bg-surface border border-divider">
        <div className="p-4 border-b-2 border-primary flex justify-between items-center gap-2 flex-wrap">
          <h3 className="font-condensed uppercase text-[14px] tracking-wider">Kartu Stok (Saldo Berjalan)</h3>
          <span className="font-mono text-[13px]">Saldo saat ini: {p.current_stock.toLocaleString('id-ID')} {p.base_unit}</span>
        </div>
        <div className="overflow-x-auto">
          <Tabel heads={['Waktu', 'Alasan', 'Perubahan', 'Saldo', 'Harga beli', 'Catatan', 'Aksi']} kanan={[2, 3]}>
            {!kartu || kartu.baris.length === 0 ? (
              <Kosong>Belum ada pergerakan stok untuk produk ini.</Kosong>
            ) : (
              kartu.baris.map((m) => {
                const bisaBatal = !m.sale_id && !m.voided_at && !m.reverses_id && !['penjualan', 'sampel'].includes(m.reason)
                return (
                  <Baris key={m.id} className={m.voided_at ? 'opacity-60' : ''}>
                    <Sel label="Waktu" className="lg:whitespace-nowrap">{tanggalWaktu(m.created_at)}</Sel>
                    <Sel label="Alasan">
                      {ALASAN[m.reason] ?? m.reason}
                      {m.voided_at && <p className="text-[11px] text-danger">Dibatalkan: {m.void_reason}</p>}
                    </Sel>
                    <Sel label="Perubahan" className={`font-mono lg:text-right lg:whitespace-nowrap ${m.qty_change < 0 ? 'text-danger' : ''} ${m.voided_at ? 'line-through' : ''}`}>
                      {m.qty_change > 0 ? '+' : ''}{m.qty_change.toLocaleString('id-ID')} {p.base_unit}
                    </Sel>
                    <Sel label="Saldo" className="font-mono font-semibold lg:text-right lg:whitespace-nowrap">
                      {m.saldo.toLocaleString('id-ID')} {p.base_unit}
                    </Sel>
                    <Sel label="Harga beli" className="font-mono lg:whitespace-nowrap">{m.unit_cost ? rupiah(m.unit_cost) : '-'}</Sel>
                    <Sel label="Catatan" className="text-[13px] text-secondary">
                      {m.note ?? '-'}
                      {m.actor && <span className="block text-[11px]">oleh {m.actor}</span>}
                    </Sel>
                    <Sel label="Aksi">{bisaBatal ? <BatalStok id={m.id} /> : <span className="text-secondary text-[12px]">—</span>}</Sel>
                  </Baris>
                )
              })
            )}
          </Tabel>
        </div>
      </section>

      {kartu && (
        <Pagination basePath={`/produk/${p.id}`} page={page} total={kartu.jumlah} size={UKURAN} />
      )}
    </div>
  )
}
