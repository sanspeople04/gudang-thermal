import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { buatPdfDokumen } from '@/lib/pdf/generate'
import { getShopeeEnv, SHOPEE_DOC_SERIES } from '@/lib/shopee/config'
import { fetchCompletedShopeeOrders } from '@/lib/shopee/client'
import type { ShopeeOrderDetail, ShopeeSyncSummary, SyncOrderNote, UnmappedSkuInfo } from '@/lib/shopee/types'

type SkuMappingRow = {
  shopee_sku: string
  product_unit_id: string
  qty_multiplier: number
  is_active: boolean
}

type ImportRpcResult = {
  status: 'imported' | 'duplicate'
  sale_id: string
  document_ids: string[]
}

const normSku = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

/**
 * Orkestrasi sinkronisasi pesanan Shopee COMPLETED -> Gudang Thermal:
 *   1. Tarik pesanan (mock / sandbox / production)
 *   2. Lewati pesanan yang order_sn-nya sudah pernah tercatat (anti-duplikasi)
 *   3. Petakan SKU Shopee -> product_unit_id lokal lewat tabel shopee_sku_mappings
 *   4. Panggil RPC atomik import_shopee_order (pelanggan Shopee Marketplace, harga aktual Shopee,
 *      HPP lokal, potong stok, terbitkan INV-SHOPEE-xxxx & FKT-SHOPEE-xxxx status lunas)
 *   5. Buat file PDF untuk Invoice & Faktur
 *   6. Catat hasil & SKU yang belum dipetakan ke shopee_sync_logs
 */
export async function syncShopeeOrders(options: {
  days?: number
  triggerType: 'manual' | 'cron'
  actorId?: string | null
}): Promise<ShopeeSyncSummary> {
  const env = getShopeeEnv()
  const admin = createAdminClient()

  let fetchedCount = 0
  let importedCount = 0
  let skippedCount = 0
  let failedCount = 0
  const unmappedSkus: UnmappedSkuInfo[] = []
  const details: SyncOrderNote[] = []

  const catatLog = async (status: 'success' | 'partial' | 'failed', errorMessage?: string) => {
    await admin.from('shopee_sync_logs').insert({
      env,
      trigger_type: options.triggerType,
      status,
      fetched_count: fetchedCount,
      imported_count: importedCount,
      skipped_count: skippedCount,
      failed_count: failedCount,
      unmapped_skus: unmappedSkus,
      details,
      error_message: errorMessage ?? null,
      created_by: options.actorId ?? null,
    })
  }

  let orders: ShopeeOrderDetail[] = []
  try {
    orders = await fetchCompletedShopeeOrders(options.days ?? 7)
    fetchedCount = orders.length
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Gagal menarik data dari Shopee.'
    await catatLog('failed', msg)
    return {
      ok: false,
      env,
      status: 'failed',
      fetchedCount: 0,
      importedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      unmappedSkus: [],
      details: [],
      errorMessage: msg,
    }
  }

  if (orders.length === 0) {
    await catatLog('success')
    return {
      ok: true,
      env,
      status: 'success',
      fetchedCount: 0,
      importedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      unmappedSkus: [],
      details: [],
    }
  }

  // Ambil daftar order_sn yang sudah ada di database (pengecekan cepat sebelum mapping)
  const orderSns = orders.map((o) => o.order_sn)
  const [existingRes, mappingRes] = await Promise.all([
    admin.from('sales').select('external_order_sn').eq('external_source', 'shopee').in('external_order_sn', orderSns),
    admin.from('shopee_sku_mappings').select('shopee_sku, product_unit_id, qty_multiplier, is_active').eq('is_active', true),
  ])

  const existingSet = new Set((existingRes.data ?? []).map((r) => String(r.external_order_sn)))
  const skuMap = new Map<string, SkuMappingRow>()
  for (const m of (mappingRes.data ?? []) as SkuMappingRow[]) {
    skuMap.set(normSku(m.shopee_sku), m)
  }

  for (const order of orders) {
    if (existingSet.has(order.order_sn)) {
      skippedCount++
      details.push({ order_sn: order.order_sn, result: 'skipped_duplicate', reason: 'Sudah pernah disinkronkan sebelumnya' })
      continue
    }

    const mappedItems: { product_unit_id: string; qty: number; unit_price: number; discount_unit: number }[] = []
    const orderUnmapped: UnmappedSkuInfo[] = []

    for (const item of order.item_list ?? []) {
      const skuRaw = (item.model_sku || item.item_sku || '').trim()
      const mapping = skuMap.get(normSku(skuRaw))
      if (!mapping) {
        orderUnmapped.push({
          order_sn: order.order_sn,
          shopee_sku: skuRaw || '(SKU KOSONG)',
          item_name: item.model_name ? `${item.item_name} — ${item.model_name}` : item.item_name,
        })
        continue
      }

      const purchasedQty = Math.max(1, Math.floor(Number(item.model_quantity_purchased) || 1))
      const mult = Math.max(1, mapping.qty_multiplier)
      const localQty = purchasedQty * mult

      const origPrice = Math.max(0, Number(item.model_original_price ?? item.model_discounted_price ?? 0))
      const discPrice = Math.max(0, Number(item.model_discounted_price ?? origPrice))
      const unitOriginal = Math.round(origPrice / mult)
      const unitNet = Math.round(discPrice / mult)
      const unitPrice = Math.max(unitOriginal, unitNet)
      const discountUnit = Math.max(0, unitPrice - unitNet)

      mappedItems.push({
        product_unit_id: mapping.product_unit_id,
        qty: localQty,
        unit_price: unitPrice,
        discount_unit: discountUnit,
      })
    }

    if (orderUnmapped.length > 0) {
      failedCount++
      unmappedSkus.push(...orderUnmapped)
      details.push({
        order_sn: order.order_sn,
        result: 'failed',
        reason: `SKU belum dipetakan: ${orderUnmapped.map((u) => u.shopee_sku).join(', ')}`,
      })
      continue
    }

    if (mappedItems.length === 0) {
      failedCount++
      details.push({ order_sn: order.order_sn, result: 'failed', reason: 'Pesanan tidak memiliki daftar item.' })
      continue
    }

    const orderTimeSec = order.pay_time || order.update_time || order.create_time
    const orderTimeIso = orderTimeSec ? new Date(orderTimeSec * 1000).toISOString() : new Date().toISOString()

    const { data: rpcRaw, error: rpcErr } = await admin.rpc('import_shopee_order', {
      p_order_sn: order.order_sn,
      p_buyer_username: order.buyer_username ?? null,
      p_order_time: orderTimeIso,
      p_items: mappedItems,
      p_series: SHOPEE_DOC_SERIES,
      p_actor_id: options.actorId ?? null,
    })

    if (rpcErr) {
      failedCount++
      details.push({ order_sn: order.order_sn, result: 'failed', reason: rpcErr.message })
      continue
    }

    const res = rpcRaw as unknown as ImportRpcResult
    if (res?.status === 'duplicate') {
      skippedCount++
      details.push({ order_sn: order.order_sn, result: 'skipped_duplicate', reason: 'Terdeteksi duplikat oleh database' })
      continue
    }

    importedCount++
    existingSet.add(order.order_sn)
    details.push({ order_sn: order.order_sn, result: 'imported' })

    // Buat file PDF Invoice & Faktur di belakang (jika gagal, bisa dibuat ulang dari menu Arsip)
    for (const docId of res?.document_ids ?? []) {
      await buatPdfDokumen(docId)
    }
  }

  const finalStatus: 'success' | 'partial' | 'failed' =
    failedCount === 0 ? 'success' : importedCount > 0 || skippedCount > 0 ? 'partial' : 'failed'

  await catatLog(finalStatus)

  return {
    ok: finalStatus !== 'failed',
    env,
    status: finalStatus,
    fetchedCount,
    importedCount,
    skippedCount,
    failedCount,
    unmappedSkus,
    details,
  }
}
