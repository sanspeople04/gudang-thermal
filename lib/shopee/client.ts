import 'server-only'
import { assertPartnerCredentials, getShopeeConfig, SHOPEE_PATHS, SHOPEE_TARGET_ORDER_STATUS } from '@/lib/shopee/config'
import { getValidShopeeSession, refreshShopeeAccessToken, signShopeeShop } from '@/lib/shopee/auth'
import { mockGetOrderDetail, mockGetOrderList } from '@/lib/shopee/mock'
import type {
  ShopeeApiEnvelope,
  ShopeeOrderDetail,
  ShopeeOrderDetailData,
  ShopeeOrderListData,
} from '@/lib/shopee/types'

/**
 * Helper panggilan GET Shop API Shopee v2 dengan penandatanganan HMAC-SHA256
 * dan auto-refresh token 1 kali jika respons menandakan access_token kedaluwarsa.
 */
async function callShopeeShopGet<T>(
  apiPath: string,
  extraParams: Record<string, string>,
  retryOnAuth = true
): Promise<ShopeeApiEnvelope<T>> {
  const cfg = getShopeeConfig()
  const { host, partnerId, partnerKey } = assertPartnerCredentials(cfg)
  const session = await getValidShopeeSession()
  const timestamp = Math.floor(Date.now() / 1000)
  const sign = signShopeeShop(partnerId, partnerKey, apiPath, timestamp, session.accessToken, session.shopId)

  const qs = new URLSearchParams({
    partner_id: String(partnerId),
    timestamp: String(timestamp),
    access_token: session.accessToken,
    shop_id: String(session.shopId),
    sign,
    ...extraParams,
  })

  const res = await fetch(`${host}${apiPath}?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(25_000),
  })

  const json = (await res.json()) as ShopeeApiEnvelope<T>
  const authExpired =
    res.status === 403 ||
    json.error === 'error_auth' ||
    json.error === 'invalid_acceess_token' ||
    json.error === 'invalid_access_token'

  if (authExpired && retryOnAuth) {
    await refreshShopeeAccessToken()
    return callShopeeShopGet<T>(apiPath, extraParams, false)
  }

  if (!res.ok || json.error) {
    throw new Error(`Shopee API error (${apiPath}): ${json.error || res.status} - ${json.message || 'tidak ada pesan'}`)
  }

  return json
}

/**
 * Menarik seluruh pesanan Shopee berstatus COMPLETED dalam rentang N hari terakhir
 * (Shopee API v2 membatasi maksimal 15 hari per permintaan; di sini dibatasi 1..14 hari).
 * Otomatis beralih ke mode simulasi saat SHOPEE_ENV=mock.
 */
export async function fetchCompletedShopeeOrders(days = 7): Promise<ShopeeOrderDetail[]> {
  const cfg = getShopeeConfig()
  const safeDays = Math.min(14, Math.max(1, Math.floor(days) || 7))

  if (cfg.env === 'mock') {
    const listRes = mockGetOrderList()
    const sns = (listRes.response?.order_list ?? []).map((o) => o.order_sn)
    if (!sns.length) return []
    const detailRes = mockGetOrderDetail(sns)
    return detailRes.response?.order_list ?? []
  }

  const timeTo = Math.floor(Date.now() / 1000)
  const timeFrom = timeTo - safeDays * 86_400

  // 1. Ambil seluruh daftar order_sn dengan paginasi cursor
  const allOrderSns: string[] = []
  let cursor = ''
  let guard = 0

  while (guard < 40) {
    guard++
    const params: Record<string, string> = {
      time_range_field: 'update_time',
      time_from: String(timeFrom),
      time_to: String(timeTo),
      page_size: '50',
      order_status: SHOPEE_TARGET_ORDER_STATUS,
    }
    if (cursor) params.cursor = cursor

    const listRes = await callShopeeShopGet<ShopeeOrderListData>(SHOPEE_PATHS.orderList, params)
    const batch = listRes.response?.order_list ?? []
    for (const row of batch) {
      if (row.order_sn) allOrderSns.push(row.order_sn)
    }

    if (!listRes.response?.more || !listRes.response.next_cursor) break
    cursor = listRes.response.next_cursor
  }

  if (allOrderSns.length === 0) return []

  // 2. Ambil detail pesanan per batch maksimal 50 order_sn (aturan Shopee v2)
  const details: ShopeeOrderDetail[] = []
  const optionalFields = 'buyer_username,item_list,pay_time,total_amount'

  for (let i = 0; i < allOrderSns.length; i += 50) {
    const chunk = allOrderSns.slice(i, i + 50)
    const detailRes = await callShopeeShopGet<ShopeeOrderDetailData>(SHOPEE_PATHS.orderDetail, {
      order_sn_list: chunk.join(','),
      response_optional_fields: optionalFields,
    })
    const rows = detailRes.response?.order_list ?? []
    for (const order of rows) {
      if (order.order_status === SHOPEE_TARGET_ORDER_STATUS) {
        details.push(order)
      }
    }
  }

  return details
}
