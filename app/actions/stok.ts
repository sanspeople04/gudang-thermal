'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import type { AksiHasil } from '@/lib/types'

const stokSchema = z
  .object({
    product_unit_id: z.guid('Pilih produk dan satuan'),
    qty: z.number({ error: 'Jumlah wajib diisi' }).int('Jumlah harus bilangan bulat').min(1, 'Jumlah minimal 1'),
    reason: z.enum(['supplier', 'retur', 'rusak'], { error: 'Pilih jenis pencatatan' }),
    note: z.string().trim().max(200, 'Catatan maksimal 200 karakter').optional(),
    unit_cost: z.number().int('Harga beli harus bilangan bulat').min(1, 'Harga beli minimal Rp 1').optional(),
  })
  .refine((d) => d.reason !== 'supplier' || d.unit_cost !== undefined, {
    message: 'Harga beli wajib diisi untuk stok dari supplier',
    path: ['unit_cost'],
  })

export async function catatStokAction(input: unknown): Promise<AksiHasil> {
  const user = await assertRole(['owner', 'admin'])
  if (!user) return { ok: false, message: 'Sesi berakhir atau akun tidak punya akses.' }

  const parsed = stokSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, message: 'Periksa kembali isian form.', errors: z.flattenError(parsed.error).fieldErrors }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('record_stock_movement', {
    p_product_unit_id: parsed.data.product_unit_id,
    p_qty: parsed.data.qty,
    p_reason: parsed.data.reason,
    p_note: parsed.data.note || null,
    p_unit_cost: parsed.data.reason === 'supplier' ? parsed.data.unit_cost : null,
  })

  if (error) return { ok: false, message: error.message }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Tersimpan. Stok sudah diperbarui.' }
}

const opnameSchema = z.object({
  product_id: z.guid('Pilih produk'),
  actual_stock: z.number({ error: 'Stok fisik wajib diisi' }).int('Harus bilangan bulat').min(0, 'Stok fisik minimal 0'),
  note: z.string().trim().min(3, 'Catatan alasan opname minimal 3 karakter').max(200, 'Catatan maksimal 200 karakter'),
})

/** Stock opname / penyesuaian stok fisik (hanya owner). */
export async function catatOpnameAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh melakukan stock opname.' }

  const parsed = opnameSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, message: 'Periksa kembali isian opname.', errors: z.flattenError(parsed.error).fieldErrors }
  }

  const supabase = await createClient()
  const { data: diff, error } = await supabase.rpc('record_stock_opname', {
    p_product_id: parsed.data.product_id,
    p_actual_stock: parsed.data.actual_stock,
    p_note: parsed.data.note,
  })
  if (error) return { ok: false, message: error.message }

  revalidatePath('/', 'layout')
  const d = Number(diff ?? 0)
  return { ok: true, message: `Opname tersimpan (selisih ${d > 0 ? '+' : ''}${d.toLocaleString('id-ID')}). Stok sistem telah disesuaikan.` }
}

/** Pembatalan / koreksi riwayat stok manual (supplier, retur, rusak, opname). Hanya owner. */
export async function batalkanStokAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh membatalkan riwayat stok.' }
  const parsed = z
    .object({
      id: z.guid(),
      reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(200, 'Alasan maksimal 200 karakter'),
    })
    .safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Alasan pembatalan wajib diisi (minimal 3 karakter).' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('void_stock_movement', {
    p_movement_id: parsed.data.id,
    p_reason: parsed.data.reason,
  })
  if (error) return { ok: false, message: error.message }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Riwayat stok dibatalkan dan saldo stok telah dikoreksi.' }
}
