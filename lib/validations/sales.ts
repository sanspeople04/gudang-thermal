import { z } from 'zod'
import { MAKS_SERI, MIN_SERI, normalisasiSeri, seriValid } from '@/lib/seri'

export const saleItemSchema = z.object({
  product_unit_id: z.guid('ID Satuan tidak valid'),
  qty: z.number().int().min(1, 'Jumlah minimal 1'),
  override_discount: z.number().int('Diskon harus bilangan bulat').min(0, 'Diskon tidak boleh negatif').optional(),
  override_reason: z.string().trim().max(150, 'Alasan maksimal 150 karakter').optional(),
})

export const createSaleSchema = z
  .object({
    customer_id: z.guid('Pilih pelanggan yang valid'),
    jenis_transaksi: z.enum(['penjualan', 'sampel'], { error: 'Pilih jenis transaksi' }),
    saluran: z.enum(['online', 'offline']).nullable(),
    catatan_saluran: z.string().trim().max(200, 'Catatan maksimal 200 karakter').optional(),
    series: z.string().trim().optional(),
    items: z.array(saleItemSchema).min(1, 'Minimal 1 produk'),
  })
  .refine(
    (d) => d.jenis_transaksi === 'sampel' || d.saluran !== null,
    { message: 'Pilih saluran penjualan (online/offline)', path: ['saluran'] }
  )
  .refine(
    (d) => d.jenis_transaksi === 'sampel' || seriValid(normalisasiSeri(d.series)),
    { message: `Isi nama seri dokumen (${MIN_SERI} sampai ${MAKS_SERI} huruf atau angka)`, path: ['series'] }
  )
  .refine(
    (d) => new Set(d.items.map((i) => i.product_unit_id)).size === d.items.length,
    { message: 'Produk dan satuan yang sama tidak boleh dipilih lebih dari sekali. Gabungkan jumlahnya di satu baris.', path: ['items'] }
  )
