'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AksiHasil } from '@/lib/types'

const angka = (label: string) =>
  z.number({ error: `${label} wajib diisi` }).int(`${label} harus bilangan bulat`).min(0, `${label} tidak boleh negatif`)

const satuanSchema = z.object({
  unit_name: z.string().trim().min(1, 'Nama satuan wajib diisi').max(30, 'Nama satuan maksimal 30 karakter'),
  multiplier: z.number({ error: 'Isi per satuan wajib diisi' }).int().min(1, 'Isi per satuan minimal 1'),
  sell_price: angka('Harga jual'),
})

const buatSchema = z
  .object({
    name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
    type: z.enum(['thermal', 'stiker', 'sampel'], { error: 'Pilih jenis produk' }),
    base_unit: z.string().trim().min(1, 'Satuan dasar wajib diisi').max(20),
    buy_price: angka('Harga beli'),
    min_stock: angka('Stok minimum'),
    initial_stock: angka('Stok awal'),
    units: z.array(satuanSchema).min(1, 'Minimal 1 satuan jual').max(8),
  })
  .refine((d) => new Set(d.units.map((u) => u.unit_name.toLowerCase())).size === d.units.length, {
    message: 'Nama satuan tidak boleh kembar',
    path: ['units'],
  })

export async function buatProdukAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh menambah produk.' }
  const p = buatSchema.safeParse(input)
  if (!p.success) return { ok: false, message: 'Periksa kembali isian form.', errors: z.flattenError(p.error).fieldErrors }
  const d = p.data

  const supabase = await createClient()
  const { error } = await supabase.rpc('create_product', {
    p_name: d.name,
    p_type: d.type,
    p_base_unit: d.base_unit,
    p_buy_price: d.buy_price,
    p_min_stock: d.min_stock,
    p_initial_stock: d.initial_stock,
    p_units: d.units.map((u) => ({ unit_name: u.unit_name, multiplier: u.multiplier, sell_price: u.sell_price })),
  })
  if (error) return { ok: false, message: error.message }

  revalidatePath('/', 'layout')
  return { ok: true, message: `Produk "${d.name}" ditambahkan.` }
}

const ubahSchema = z.object({
  id: z.guid(),
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
  type: z.enum(['thermal', 'stiker', 'sampel']),
  buy_price: angka('Harga beli'),
  min_stock: angka('Stok minimum'),
  is_active: z.boolean(),
})

export async function ubahProdukAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mengubah produk.' }
  const p = ubahSchema.safeParse(input)
  if (!p.success) return { ok: false, message: 'Periksa kembali isian form.', errors: z.flattenError(p.error).fieldErrors }

  const supabase = await createClient()
  const { id, ...nilai } = p.data
  const { error } = await supabase.from('products').update(nilai).eq('id', id)
  if (error) return { ok: false, message: error.message }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Produk diperbarui.' }
}

/**
 * Hapus permanen produk (hanya owner).
 * Diizinkan selama produk belum pernah dipakai di transaksi, jadwal kirim, atau pergerakan stok selain stok awal.
 * Jika sudah dipakai, tolak dengan pesan jelas agar owner menonaktifkannya demi keutuhan laporan.
 */
export async function hapusProdukAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh menghapus produk.' }
  const p = z.object({ id: z.guid() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Data tidak valid.' }

  const admin = createAdminClient()

  // 1. Cek pergerakan stok selain stok awal (is_opening = false)
  const { count: realMovCount, error: mErr } = await admin
    .from('stock_movements')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', p.data.id)
    .eq('is_opening', false)
  if (mErr) return { ok: false, message: mErr.message }
  if ((realMovCount ?? 0) > 0) {
    return {
      ok: false,
      message: 'Produk sudah memiliki riwayat stok/transaksi sehingga tidak bisa dihapus permanen. Buka Detail & Ubah lalu nonaktifkan produk.',
    }
  }

  // 2. Cek apakah satuan produk ini dipakai di sale_items atau scheduled_order_items
  const { data: unitRows } = await admin.from('product_units').select('id').eq('product_id', p.data.id)
  const unitIds = (unitRows ?? []).map((u) => u.id as string)
  if (unitIds.length > 0) {
    const [{ count: saleCount }, { count: schedCount }] = await Promise.all([
      admin.from('sale_items').select('id', { count: 'exact', head: true }).in('product_unit_id', unitIds),
      admin.from('scheduled_order_items').select('id', { count: 'exact', head: true }).in('product_unit_id', unitIds),
    ])
    if ((saleCount ?? 0) > 0 || (schedCount ?? 0) > 0) {
      return {
        ok: false,
        message: 'Produk sudah terpakai di transaksi/jadwal sehingga tidak bisa dihapus permanen. Nonaktifkan saja agar riwayat tetap aman.',
      }
    }
  }

  // 3. Hapus baris stok awal (is_opening = true) jika ada, lalu hapus produk (cascade ke product_units & diskon)
  const { error: delMovErr } = await admin
    .from('stock_movements')
    .delete()
    .eq('product_id', p.data.id)
    .eq('is_opening', true)
  if (delMovErr) return { ok: false, message: delMovErr.message }

  const { error } = await admin.from('products').delete().eq('id', p.data.id)
  if (error) {
    if (error.code === '23503') {
      return { ok: false, message: 'Produk sudah terpakai di transaksi/jadwal. Nonaktifkan saja agar riwayat tetap aman.' }
    }
    return { ok: false, message: error.message }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Produk berhasil dihapus.' }
}

export async function tambahSatuanAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mengubah produk.' }
  const p = satuanSchema.extend({ product_id: z.guid() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Periksa kembali isian satuan.', errors: z.flattenError(p.error).fieldErrors }

  const supabase = await createClient()
  const { error } = await supabase.from('product_units').insert({
    product_id: p.data.product_id,
    unit_name: p.data.unit_name,
    base_qty_multiplier: p.data.multiplier,
    sell_price: p.data.sell_price,
    is_active: true,
  })
  if (error) {
    const kembar = error.message.includes('duplicate') || error.code === '23505'
    return { ok: false, message: kembar ? 'Satuan dengan nama itu sudah ada.' : error.message }
  }
  revalidatePath('/', 'layout')
  return { ok: true, message: 'Satuan ditambahkan.' }
}

/** Ubah nama satuan, harga jual, atau status aktif satuan. Isi (multiplier) tetap terkunci demi akurasi riwayat. */
export async function ubahSatuanAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mengubah satuan.' }
  const p = z
    .object({
      id: z.guid(),
      unit_name: z.string().trim().min(1, 'Nama satuan wajib diisi').max(30),
      sell_price: angka('Harga jual'),
      is_active: z.boolean(),
    })
    .safeParse(input)
  if (!p.success) return { ok: false, message: 'Periksa nama satuan dan harga jual (angka bulat minimal 0).' }

  const supabase = await createClient()
  const { error } = await supabase
    .from('product_units')
    .update({ unit_name: p.data.unit_name, sell_price: p.data.sell_price, is_active: p.data.is_active })
    .eq('id', p.data.id)
  if (error) {
    const kembar = error.message.includes('duplicate') || error.code === '23505'
    return { ok: false, message: kembar ? 'Nama satuan sudah dipakai di produk ini.' : error.message }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Satuan diperbarui.' }
}

/** Hapus satuan HANYA jika belum pernah dipakai di transaksi atau jadwal, dan produk masih punya minimal 1 satuan lain. */
export async function hapusSatuanAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh menghapus satuan.' }
  const p = z.object({ id: z.guid(), product_id: z.guid() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Data tidak valid.' }

  const supabase = await createClient()
  const { count: unitCount } = await supabase
    .from('product_units')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', p.data.product_id)
  if ((unitCount ?? 0) <= 1) {
    return { ok: false, message: 'Produk minimal harus memiliki 1 satuan jual.' }
  }

  const { error } = await supabase.from('product_units').delete().eq('id', p.data.id)
  if (error) {
    if (error.code === '23503') {
      return { ok: false, message: 'Satuan sudah pernah dipakai di transaksi/jadwal. Nonaktifkan saja agar riwayat tetap utuh.' }
    }
    return { ok: false, message: error.message }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Satuan dihapus.' }
}
