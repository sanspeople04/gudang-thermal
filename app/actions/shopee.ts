'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { refreshShopeeAccessToken } from '@/lib/shopee/auth'
import { syncShopeeOrders } from '@/lib/shopee/sync'
import type { ShopeeSyncSummary } from '@/lib/shopee/types'
import type { AksiHasil } from '@/lib/types'

export type SinkronHasil = AksiHasil & { summary?: ShopeeSyncSummary }

/** Tarik transaksi Shopee COMPLETED (manual dari halaman /shopee). */
export async function sinkronShopeeAction(input: unknown): Promise<SinkronHasil> {
  const user = await assertRole(['owner', 'admin'])
  if (!user) return { ok: false, message: 'Sesi berakhir atau akun tidak punya akses.' }

  const p = z
    .object({
      days: z.number().int().min(1, 'Minimal 1 hari').max(14, 'Maksimal 14 hari per tarikan (batas Shopee 15 hari)'),
    })
    .safeParse(input)
  if (!p.success) return { ok: false, message: 'Rentang hari tidak valid (1 sampai 14 hari).' }

  const summary = await syncShopeeOrders({
    days: p.data.days,
    triggerType: 'manual',
    actorId: user.id,
  })

  revalidatePath('/', 'layout')

  if (summary.errorMessage) {
    return { ok: false, message: summary.errorMessage, summary }
  }

  const bagian = [
    `Ditarik ${summary.fetchedCount} pesanan selesai`,
    `masuk ${summary.importedCount}`,
    `duplikat dilewati ${summary.skippedCount}`,
    summary.failedCount > 0 ? `gagal ${summary.failedCount}` : null,
  ].filter(Boolean)

  return {
    ok: summary.status !== 'failed',
    message: bagian.join(' · ') + '.',
    summary,
  }
}

const mappingSchema = z.object({
  shopee_sku: z.string().trim().min(1, 'SKU Shopee wajib diisi').max(100, 'SKU maksimal 100 karakter'),
  shopee_item_name: z.string().trim().max(150, 'Nama item maksimal 150 karakter').optional(),
  product_unit_id: z.guid('Pilih produk dan satuan lokal'),
  qty_multiplier: z.number({ error: 'Pengali wajib diisi' }).int('Harus bilangan bulat').min(1, 'Minimal 1').max(1000, 'Maksimal 1000'),
})

/** Tambah atau perbarui pemetaan SKU Shopee -> satuan produk lokal (khusus owner). */
export async function simpanMappingSkuAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mengatur pemetaan SKU.' }
  const p = mappingSchema.safeParse(input)
  if (!p.success) return { ok: false, message: 'Periksa kembali isian pemetaan SKU.', errors: z.flattenError(p.error).fieldErrors }

  const skuNorm = p.data.shopee_sku.toUpperCase()
  const supabase = await createClient()

  // Cek apakah SKU (case-insensitive) sudah ada
  const { data: existing } = await supabase
    .from('shopee_sku_mappings')
    .select('id')
    .ilike('shopee_sku', skuNorm)
    .maybeSingle()

  if (existing) {
    const { error } = await supabase
      .from('shopee_sku_mappings')
      .update({
        shopee_sku: skuNorm,
        shopee_item_name: p.data.shopee_item_name || null,
        product_unit_id: p.data.product_unit_id,
        qty_multiplier: p.data.qty_multiplier,
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
    if (error) return { ok: false, message: error.message }
    revalidatePath('/shopee')
    return { ok: true, message: `Pemetaan SKU "${skuNorm}" diperbarui.` }
  }

  const { error } = await supabase.from('shopee_sku_mappings').insert({
    shopee_sku: skuNorm,
    shopee_item_name: p.data.shopee_item_name || null,
    product_unit_id: p.data.product_unit_id,
    qty_multiplier: p.data.qty_multiplier,
    is_active: true,
  })
  if (error) return { ok: false, message: error.message }

  revalidatePath('/shopee')
  return { ok: true, message: `Pemetaan SKU "${skuNorm}" disimpan.` }
}

/** Hapus pemetaan SKU Shopee (khusus owner). */
export async function hapusMappingSkuAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh menghapus pemetaan SKU.' }
  const p = z.object({ id: z.guid() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Data tidak valid.' }

  const supabase = await createClient()
  const { error } = await supabase.from('shopee_sku_mappings').delete().eq('id', p.data.id)
  if (error) return { ok: false, message: error.message }

  revalidatePath('/shopee')
  return { ok: true, message: 'Pemetaan SKU dihapus.' }
}

/** Refresh access_token Shopee secara manual (khusus owner, mode sandbox/production). */
export async function refreshTokenShopeeAction(): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh memperbarui token Shopee.' }
  try {
    const t = await refreshShopeeAccessToken()
    revalidatePath('/shopee')
    return { ok: true, message: `Token toko #${t.shop_id} berhasil diperbarui.` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'Gagal memperbarui token Shopee.' }
  }
}
