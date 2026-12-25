export type ShopeeEnv = 'mock' | 'sandbox' | 'production'

/** Struktur standar amplop respons Shopee Open Platform API v2 */
export type ShopeeApiEnvelope<T> = {
  error: string
  message: string
  warning?: string
  request_id: string
  response?: T
}

/** Respons POST /api/v2/auth/token/get dan /api/v2/auth/access_token/get */
export type ShopeeTokenResponse = {
  error: string
  message: string
  request_id: string
  access_token?: string
  refresh_token?: string
  expire_in?: number // detik (umumnya 14400 = 4 jam)
  partner_id?: number
  shop_id?: number
  merchant_id_list?: number[]
  shop_id_list?: number[]
}

/** Respons GET /api/v2/order/get_order_list */
export type ShopeeOrderListData = {
  more: boolean
  next_cursor: string
  order_list: {
    order_sn: string
    order_status?: string
  }[]
}

/** Item produk di dalam respons GET /api/v2/order/get_order_detail */
export type ShopeeOrderItem = {
  item_id: number
  item_name: string
  item_sku: string
  model_id: number
  model_name: string
  model_sku: string
  model_quantity_purchased: number
  model_original_price: number
  model_discounted_price: number
}

/** Detail pesanan di dalam respons GET /api/v2/order/get_order_detail */
export type ShopeeOrderDetail = {
  order_sn: string
  order_status: string
  create_time: number // Unix timestamp (detik)
  update_time: number // Unix timestamp (detik)
  pay_time?: number | null
  buyer_username?: string
  currency: string
  total_amount: number
  item_list: ShopeeOrderItem[]
}

export type ShopeeOrderDetailData = {
  order_list: ShopeeOrderDetail[]
}

export type UnmappedSkuInfo = {
  order_sn: string
  shopee_sku: string
  item_name: string
}

export type SyncOrderNote = {
  order_sn: string
  result: 'imported' | 'skipped_duplicate' | 'failed'
  reason?: string
}

export type ShopeeSyncSummary = {
  ok: boolean
  env: ShopeeEnv
  status: 'success' | 'partial' | 'failed'
  fetchedCount: number
  importedCount: number
  skippedCount: number
  failedCount: number
  unmappedSkus: UnmappedSkuInfo[]
  details: SyncOrderNote[]
  errorMessage?: string
}
