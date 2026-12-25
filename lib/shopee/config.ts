import 'server-only'
import type { ShopeeEnv } from '@/lib/shopee/types'

/**
 * Konfigurasi terpusat Shopee Open Platform API v2.
 * Semua kredensial dibaca dari Environment Variables (.env.local / Vercel Env Vars).
 *
 * Host resmi Shopee Open Platform API v2:
 *   - Sandbox    : https://partner.test-stable.shopeemobile.com
 *   - Production : https://partner.shopeemobile.com
 */
export const SHOPEE_HOSTS: Record<Exclude<ShopeeEnv, 'mock'>, string> = {
  sandbox: 'https://partner.test-stable.shopeemobile.com',
  production: 'https://partner.shopeemobile.com',
}

/** Path resmi Shopee Open Platform API v2 */
export const SHOPEE_PATHS = {
  authPartner: '/api/v2/shop/auth_partner',
  tokenGet: '/api/v2/auth/token/get',
  tokenRefresh: '/api/v2/auth/access_token/get',
  orderList: '/api/v2/order/get_order_list',
  orderDetail: '/api/v2/order/get_order_detail',
} as const

/**
 * Status pesanan Shopee yang memicu pencatatan transaksi & pemotongan stok.
 * Sesuai konfigurasi gudang: hanya pesanan selesai (COMPLETED) yang ditarik.
 */
export const SHOPEE_TARGET_ORDER_STATUS = 'COMPLETED' as const

/** Seri dokumen otomatis untuk invoice & faktur pesanan Shopee (INV-SHOPEE-xxxx / FKT-SHOPEE-xxxx) */
export const SHOPEE_DOC_SERIES = 'SHOPEE' as const

function bersihkanEnv(val: string | undefined): string {
  const s = (val ?? '').trim()
  // Anggap string placeholder bawaan dari .env.example sebagai belum diisi
  if (!s || s.startsWith('ISI_') || s.includes('DI_SINI')) return ''
  return s
}

export function getShopeeEnv(): ShopeeEnv {
  const raw = (process.env.SHOPEE_ENV ?? 'mock').trim().toLowerCase()
  if (raw === 'sandbox' || raw === 'production') return raw
  return 'mock'
}

export type ShopeeConfig = {
  env: ShopeeEnv
  host: string | null
  partnerId: number | null
  partnerKey: string
  shopId: number | null
  accessToken: string
  refreshToken: string
  redirectUrl: string
  syncSecret: string
}

export function getShopeeConfig(): ShopeeConfig {
  const env = getShopeeEnv()
  const rawPartnerId = bersihkanEnv(process.env.SHOPEE_PARTNER_ID)
  const rawShopId = bersihkanEnv(process.env.SHOPEE_SHOP_ID)
  const partnerId = rawPartnerId && /^\d+$/.test(rawPartnerId) ? Number(rawPartnerId) : null
  const shopId = rawShopId && /^\d+$/.test(rawShopId) ? Number(rawShopId) : null

  return {
    env,
    host: env === 'mock' ? null : SHOPEE_HOSTS[env],
    partnerId,
    partnerKey: bersihkanEnv(process.env.SHOPEE_PARTNER_KEY),
    shopId,
    accessToken: bersihkanEnv(process.env.SHOPEE_ACCESS_TOKEN),
    refreshToken: bersihkanEnv(process.env.SHOPEE_REFRESH_TOKEN),
    redirectUrl: bersihkanEnv(process.env.SHOPEE_REDIRECT_URL),
    syncSecret: bersihkanEnv(process.env.SHOPEE_SYNC_SECRET),
  }
}

export function assertPartnerCredentials(cfg: ShopeeConfig): { host: string; partnerId: number; partnerKey: string } {
  if (cfg.env === 'mock' || !cfg.host) {
    throw new Error('Fungsi API live tidak dapat dipanggil pada mode SHOPEE_ENV=mock.')
  }
  if (!cfg.partnerId || !cfg.partnerKey) {
    throw new Error('SHOPEE_PARTNER_ID dan SHOPEE_PARTNER_KEY belum diisi di .env.local / Environment Variables Vercel.')
  }
  return { host: cfg.host, partnerId: cfg.partnerId, partnerKey: cfg.partnerKey }
}

/** Ringkasan aman untuk ditampilkan di UI (tidak pernah membocorkan kunci/token ke browser). */
export function getSafeShopeeConfigStatus() {
  const cfg = getShopeeConfig()
  return {
    env: cfg.env,
    host: cfg.host,
    hasPartnerCreds: Boolean(cfg.partnerId && cfg.partnerKey),
    partnerId: cfg.partnerId,
    hasEnvTokens: Boolean(cfg.shopId && cfg.accessToken && cfg.refreshToken),
    envShopId: cfg.shopId,
    hasRedirectUrl: Boolean(cfg.redirectUrl),
    hasSyncSecret: Boolean(cfg.syncSecret),
    targetStatus: SHOPEE_TARGET_ORDER_STATUS,
    docSeries: SHOPEE_DOC_SERIES,
  }
}
