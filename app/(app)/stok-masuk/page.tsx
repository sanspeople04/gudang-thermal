import { PackagePlus } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { rupiah, tanggalWaktu } from '@/lib/format'
import StokForm, { type UnitOption } from '@/components/stok/StokForm'
import OpnameForm, { type OpnameProduct } from '@/components/stok/OpnameForm'
import BatalStok from '@/components/stok/BatalStok'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type UnitRow = {
  id: string
  unit_name: string
  base_qty_multiplier: number
  is_active: boolean
  products: { name: string; base_unit: string; is_active: boolean } | null
}
type MasukRow = {
  id: string
  reason: string
  qty_change: number
  unit_cost: number | null
  note: string | null
  voided_at: string | null
  void_reason: string | null
  reverses_id: string | null
  created_at: string
  products: { name: string; base_unit: string } | null
  profiles: { full_name: string } | null
}

const ALASAN: Record<string, string> = { supplier: 'Supplier', retur: 'Retur', opname: 'Opname' }

export default async function StokMasukPage() {
  const user = await requireRole(['owner', 'admin'])
  const isOwner = user.role === 'owner'
  const supabase = await createClient()

  const [unitRes, prodRes, riwayatRes] = await Promise.all([
    supabase
      .from('product_units')
      .select('id, unit_name, base_qty_multiplier, is_active, products(name, base_unit, is_active)')
      .eq('is_active', true),
    isOwner
      ? supabase.from('products').select('id, name, base_unit, current_stock').eq('is_active', true).order('name')
      : Promise.resolve({ data: [] }),
    supabase
      .from('stock_movements')
      .select('id, reason, qty_change, unit_cost, note, voided_at, void_reason, reverses_id, created_at, products(name, base_unit), profiles:created_by(full_name)')
      .in('reason', ['supplier', 'retur', 'opname'])
      .eq('is_opening', false)
      .order('created_at', { ascending: false })
      .limit(20),
  ])

  const units: UnitOption[] = ((unitRes.data ?? []) as unknown as UnitRow[])
    .filter((u) => u.products?.is_active)
    .map((u) => ({
      id: u.id,
      baseUnit: u.products?.base_unit ?? 'satuan',
      label: `${u.products?.name ?? '?'} — ${u.unit_name}${u.base_qty_multiplier > 1 ? ` (isi ${u.base_qty_multiplier} ${u.products?.base_unit})` : ''}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))

  const opnameProducts: OpnameProduct[] = ((prodRes.data ?? []) as { id: string; name: string; base_unit: string; current_stock: number }[]).map((p) => ({
    id: p.id,
    name: p.name,
    baseUnit: p.base_unit,
    currentStock: p.current_stock,
  }))

  const riwayat = (riwayatRes.data ?? []) as unknown as MasukRow[]

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div className="border-b border-divider pb-4">
        <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2">
          <PackagePlus size={24} /> Stok Masuk &amp; Opname
        </h2>
        <p className="text-[13px] text-secondary mt-1">
          Catat barang datang dari supplier, retur dari pelanggan, atau sesuaikan stok fisik lewat Stock Opname.
        </p>
      </div>

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Catat stok masuk</h3>
        {units.length === 0 ? (
          <p className="text-[14px] text-secondary">Belum ada produk aktif. Owner dapat menambahkannya di menu Produk.</p>
        ) : (
          <StokForm
            units={units}
            reasons={[
              { value: 'supplier', label: 'Dari supplier' },
              { value: 'retur', label: 'Retur dari pelanggan' },
            ]}
            submitLabel="Simpan stok masuk"
            noteLabel="Supplier / catatan (opsional)"
          />
        )}
      </section>

      {isOwner && (
        <section className="bg-surface border border-divider p-4 md:p-6">
          <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">
            Stock Opname (Hanya Owner)
          </h3>
          <p className="text-[13px] text-secondary mb-4">
            Sesuaikan saldo sistem dengan hasil hitung fisik gudang tanpa mengacaukan data pembelian supplier atau kerugian rusak.
          </p>
          {opnameProducts.length === 0 ? (
            <p className="text-[14px] text-secondary">Belum ada produk aktif.</p>
          ) : (
            <OpnameForm products={opnameProducts} />
          )}
        </section>
      )}

      <section className="bg-surface border border-divider">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary p-4">Riwayat stok masuk &amp; opname terakhir</h3>
        <div className="overflow-x-auto">
          <Tabel heads={isOwner ? ['Waktu', 'Produk', 'Jumlah', 'Harga beli', 'Jenis', 'Dicatat oleh', 'Aksi'] : ['Waktu', 'Produk', 'Jumlah', 'Harga beli', 'Jenis', 'Dicatat oleh']}>
            {riwayat.length === 0 && <Kosong>Belum ada stok masuk atau opname.</Kosong>}
            {riwayat.map((r) => (
              <Baris key={r.id} className={r.voided_at ? 'opacity-60' : ''}>
                <Sel label="Waktu" className="lg:whitespace-nowrap">{tanggalWaktu(r.created_at)}</Sel>
                <Sel label="Produk">{r.products?.name}</Sel>
                <Sel label="Jumlah" className={`font-mono lg:whitespace-nowrap ${r.qty_change < 0 ? 'text-danger' : ''} ${r.voided_at ? 'line-through' : ''}`}>
                  {r.qty_change > 0 ? '+' : ''}{r.qty_change.toLocaleString('id-ID')} {r.products?.base_unit}
                </Sel>
                <Sel label="Harga beli" className="font-mono lg:whitespace-nowrap">
                  {r.reason === 'supplier' && r.unit_cost ? `${rupiah(r.unit_cost)}/${r.products?.base_unit}` : '-'}
                </Sel>
                <Sel label="Jenis">
                  {ALASAN[r.reason] ?? r.reason}{r.note ? ` · ${r.note}` : ''}
                  {r.voided_at && <p className="text-[11px] text-danger">Dibatalkan: {r.void_reason}</p>}
                </Sel>
                <Sel label="Dicatat oleh">{r.profiles?.full_name ?? '-'}</Sel>
                {isOwner && (
                  <Sel label="Aksi">
                    {!r.voided_at && !r.reverses_id ? <BatalStok id={r.id} /> : <span className="text-secondary text-[12px]">—</span>}
                  </Sel>
                )}
              </Baris>
            ))}
          </Tabel>
        </div>
      </section>
    </div>
  )
}
