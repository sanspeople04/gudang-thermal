import 'server-only'
import type { ShopeeApiEnvelope, ShopeeOrderDetail, ShopeeOrderDetailData, ShopeeOrderListData } from '@/lib/shopee/types'

/**
 * Data simulasi (SHOPEE_ENV=mock) yang mengikuti format JSON asli
 * Shopee Open Platform API v2 (/api/v2/order/get_order_list & /api/v2/order/get_order_detail).
 *
 * Contoh SKU simulasi yang disediakan:
 *   - THM-57X30-DUS   (untuk uji pemetaan berhasil -> potong stok + buat INV/FKT seri SHOPEE)
 *   - THM-80X80-ROLL  (untuk uji pesanan multi-item / harga promo diskon Shopee)
 *   - SKU-BELUM-PETA  (sengaja belum dipetakan agar Anda bisa menguji log peringatan SKU tidak cocok)
 *
 * Tips: Di halaman Shopee -> Pemetaan SKU, petakan minimal "THM-57X30-DUS" ke salah satu produk
 * yang sudah memiliki stok, lalu klik "Sinkronisasi Transaksi Shopee" dua kali untuk mengetes
 * pemotongan stok sekaligus pengaman anti-duplikasi order_sn.
 */
export const MOCK_SAMPLE_SKUS = [
  { sku: 'THM-57X30-DUS', contohNama: 'Kertas Thermal 57x30mm (1 Dus)' },
  { sku: 'THM-80X80-ROLL', contohNama: 'Kertas Thermal 80x80mm (Satuan Roll)' },
  { sku: 'SKU-BELUM-PETA', contohNama: 'Contoh SKU Sengaja Tidak Dipetakan (Uji Log Error)' },
] as const

function buildMockOrders(): ShopeeOrderDetail[] {
  const nowSec = Math.floor(Date.now() / 1000)
  // Nomor pesanan dibuat tetap untuk tanggal hari ini agar tombol "Sinkronisasi" ke-2 kali
  // langsung membuktikan pengaman ANTI-DUPLIKASI order_sn!
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).replace(/-/g, '').slice(2)

  return [
    {
      order_sn: `${ymd}SHPMOCK001`,
      order_status: 'COMPLETED',
      create_time: nowSec - 7200,
      update_time: nowSec - 1800,
      pay_time: nowSec - 7000,
      buyer_username: 'warung_kasir_bogor',
      currency: 'IDR',
      total_amount: 325000,
      item_list: [
        {
          item_id: 240100001,
          item_name: 'Kertas Struk Thermal 57x30mm EDC',
          item_sku: 'THM-57X30',
          model_id: 9901001,
          model_name: '1 Dus (100 Roll)',
          model_sku: 'THM-57X30-DUS',
          model_quantity_purchased: 1,
          model_original_price: 335000,
          model_discounted_price: 325000,
        },
      ],
    },
    {
      order_sn: `${ymd}SHPMOCK002`,
      order_status: 'COMPLETED',
      create_time: nowSec - 5400,
      update_time: nowSec - 1200,
      pay_time: nowSec - 5200,
      buyer_username: 'kopi_senja_cibinong',
      currency: 'IDR',
      total_amount: 65000,
      item_list: [
        {
          item_id: 240100002,
          item_name: 'Kertas Thermal 80x80mm Kasir',
          item_sku: 'THM-80X80',
          model_id: 9901002,
          model_name: 'Eceran Roll',
          model_sku: 'THM-80X80-ROLL',
          model_quantity_purchased: 5,
          model_original_price: 14000,
          model_discounted_price: 13000,
        },
      ],
    },
    {
      order_sn: `${ymd}SHPMOCK003`,
      order_status: 'COMPLETED',
      create_time: nowSec - 3600,
      update_time: nowSec - 600,
      pay_time: nowSec - 3500,
      buyer_username: 'minimarket_test_sku',
      currency: 'IDR',
      total_amount: 45000,
      item_list: [
        {
          item_id: 240100003,
          item_name: 'Label Barcode 100x150 (Belum Dipetakan)',
          item_sku: 'SKU-BELUM-PETA',
          model_id: 0,
          model_name: '',
          model_sku: 'SKU-BELUM-PETA',
          model_quantity_purchased: 1,
          model_original_price: 45000,
          model_discounted_price: 45000,
        },
      ],
    },
  ]
}

export function mockGetOrderList(): ShopeeApiEnvelope<ShopeeOrderListData> {
  const orders = buildMockOrders()
  return {
    error: '',
    message: '',
    request_id: `mock-list-${Date.now()}`,
    response: {
      more: false,
      next_cursor: '',
      order_list: orders.map((o) => ({ order_sn: o.order_sn, order_status: o.order_status })),
    },
  }
}

export function mockGetOrderDetail(orderSnList: string[]): ShopeeApiEnvelope<ShopeeOrderDetailData> {
  const wanted = new Set(orderSnList)
  const orders = buildMockOrders().filter((o) => wanted.has(o.order_sn))
  return {
    error: '',
    message: '',
    request_id: `mock-detail-${Date.now()}`,
    response: {
      order_list: orders,
    },
  }
}
