import { Calendar } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { hariIniJakarta, tanggal } from '@/lib/format'
import { ambilDaftarSeri } from '@/lib/seri-data'
import FormJadwal from '@/components/jadwal/FormJadwal'
import AksiJadwal from '@/components/jadwal/AksiJadwal'
import Pagination from '@/components/Pagination'
import { Tabel, Baris, Sel, Kosong } from '@/components/tabel'

type Order = {
  id: string
  customer_id: string
  delivery_date: string
  status: 'terjadwal' | 'dikirim' | 'dibatalkan'
  note: string | null
  customers: { name: string } | null
  scheduled_order_items: {
    product_unit_id: string
    qty: number
    product_units: { unit_name: string; products: { name: string } | null } | null
  }[]
}
type UnitRow = { id: string; unit_name: string; is_active: boolean; products: { name: string; is_active: boolean } | null }

const SELECT =
  'id, customer_id, delivery_date, status, note, customers(name), scheduled_order_items(product_unit_id, qty, product_units(unit_name, products(name)))'
const UKURAN = 15

function Items({ o }: { o: Order }) {
  return (
    <>
      {o.scheduled_order_items.map((it, i) => (
        <p key={i} className="text-[13px] text-secondary">
          {it.product_units?.products?.name} · {it.qty} {it.product_units?.unit_name}
        </p>
      ))}
      {o.note && <p className="text-[12px] text-primary mt-1 italic">Catatan: {o.note}</p>}
    </>
  )
}

export default async function JadwalPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireRole(['owner', 'admin'])
  const sp = await searchParams
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const from = (page - 1) * UKURAN
  const to = from + UKURAN - 1

  const supabase = await createClient()
  const hariIni = hariIniJakarta()

  const [daftarSeri, custRes, unitRes, aktifRes, riwayatRes] = await Promise.all([
    ambilDaftarSeri(),
    supabase.from('customers').select('id, name').eq('is_active', true).order('name'),
    supabase.from('product_units').select('id, unit_name, is_active, products(name, is_active)').eq('is_active', true),
    supabase.from('scheduled_orders').select(SELECT).eq('status', 'terjadwal').order('delivery_date'),
    supabase
      .from('scheduled_orders')
      .select(SELECT, { count: 'exact' })
      .neq('status', 'terjadwal')
      .order('delivery_date', { ascending: false })
      .range(from, to),
  ])

  const customers = (custRes.data ?? []) as { id: string; name: string }[]
  const units = ((unitRes.data ?? []) as unknown as UnitRow[])
    .filter((u) => u.products?.is_active)
    .map((u) => ({ id: u.id, label: `${u.products!.name} (${u.unit_name})` }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const aktif = (aktifRes.data ?? []) as unknown as Order[]
  const riwayat = (riwayatRes.data ?? []) as unknown as Order[]
  const totalRiwayat = riwayatRes.count ?? 0

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div className="border-b border-divider pb-4">
        <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2"><Calendar size={24} /> Jadwal Kirim</h2>
        <p className="text-[13px] text-secondary mt-1">Pesanan yang akan dikirim. Anda dapat mengubah jadwal atau memprosesnya menjadi penjualan.</p>
      </div>

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Tambah jadwal</h3>
        {customers.length === 0 || units.length === 0 ? (
          <p className="text-[14px] text-secondary">Data pelanggan atau produk aktif belum tersedia.</p>
        ) : (
          <FormJadwal customers={customers} units={units} hariIni={hariIni} />
        )}
      </section>

      <section className="bg-surface border border-divider">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary p-4">Menunggu dikirim ({aktif.length})</h3>
        {aktif.length === 0 && <p className="p-4 text-[14px] text-secondary">Tidak ada pesanan terjadwal.</p>}
        {aktif.map((o) => {
          const telat = o.delivery_date < hariIni
          const hariIniItu = o.delivery_date === hariIni
          return (
            <div key={o.id} className={`m-4 p-4 bg-page border-l-[6px] ${telat ? 'border-danger' : hariIniItu ? 'border-accent' : 'border-primary'}`}>
              <div className="flex justify-between gap-3 flex-wrap mb-2">
                <p className="font-bold text-[15px]">{o.customers?.name ?? '-'}</p>
                <p className={`font-condensed uppercase text-[12px] tracking-wider ${telat ? 'text-danger' : ''}`}>
                  {telat ? 'Terlambat · ' : hariIniItu ? 'Hari ini · ' : ''}{tanggal(o.delivery_date)}
                </p>
              </div>
              <Items o={o} />
              <div className="mt-3">
                <AksiJadwal
                  id={o.id}
                  customerId={o.customer_id}
                  deliveryDate={o.delivery_date}
                  note={o.note ?? ''}
                  items={o.scheduled_order_items.map((it) => ({ product_unit_id: it.product_unit_id, qty: it.qty }))}
                  customers={customers}
                  units={units}
                  daftarSeri={daftarSeri}
                />
              </div>
            </div>
          )
        })}
      </section>

      <section className="bg-surface border border-divider">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary p-4">Riwayat jadwal</h3>
        <div className="overflow-x-auto">
          <Tabel heads={['Tanggal', 'Pelanggan & Barang', 'Status']}>
            {riwayat.length === 0 && <Kosong>Belum ada riwayat.</Kosong>}
            {riwayat.map((o) => (
              <Baris key={o.id}>
                <Sel label="Tanggal" className="lg:whitespace-nowrap">{tanggal(o.delivery_date)}</Sel>
                <Sel label="Pelanggan & Barang">{o.customers?.name ?? '-'}<Items o={o} /></Sel>
                <Sel label="Status" className="capitalize">{o.status}</Sel>
              </Baris>
            ))}
          </Tabel>
        </div>
      </section>

      <Pagination basePath="/jadwal" page={page} total={totalRiwayat} size={UKURAN} />
    </div>
  )
}
