import 'server-only'
import crypto from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertPartnerCredentials, getShopeeConfig, SHOPEE_PATHS } from '@/lib/shopee/config'
import type { ShopeeTokenResponse } from '@/lib/shopee/types'

/**
 * Signature HMAC-SHA256 standar Shopee Open Platform API v2 untuk Public/Auth API:
 * base_string = partner_id + api_path + timestamp
 */
export function signShopeePublic(partnerId: number, partnerKey: string, apiPath: string, timestamp: number): string {
  const baseString = `${partnerId}${apiPath}${timestamp}`
  return crypto.createHmac('sha256', partnerKey).update(baseString).digest('hex')
}

/**
 * Signature HMAC-SHA256 standar Shopee Open Platform API v2 untuk Shop API:
 * base_string = partner_id + api_path + timestamp + access_token + shop_id
 */
export function signShopeeShop(
  partnerId: number,
  partnerKey: string,
  apiPath: string,
  timestamp: number,
  accessToken: string,
  shopId: number
): string {
  const baseString = `${partnerId}${apiPath}${timestamp}${accessToken}${shopId}`
  return crypto.createHmac('sha256', partnerKey).update(baseString).digest('hex')
}

/**
 * Membuat URL otorisasi toko Shopee (/api/v2/shop/auth_partner).
 * Pemilik toko membuka URL ini, login ke Seller Centre, lalu diarahkan kembali ke /api/shopee/callback.
 */
export function buildShopeeAuthUrl(overrideRedirectUrl?: string): string {
  const cfg = getShopeeConfig()
  const { host, partnerId, partnerKey } = assertPartnerCredentials(cfg)
  const redirect = (overrideRedirectUrl || cfg.redirectUrl).trim()
  if (!redirect) {
    throw new Error('SHOPEE_REDIRECT_URL belum diisi. Contoh: https://domain-anda.vercel.app/api/shopee/callback')
  }
  const timestamp = Math.floor(Date.now() / 1000)
  const sign = signShopeePublic(partnerId, partnerKey, SHOPEE_PATHS.authPartner, timestamp)
  const qs = new URLSearchParams({
    partner_id: String(partnerId),
    timestamp: String(timestamp),
    sign,
    redirect,
  })
  return `${host}${SHOPEE_PATHS.authPartner}?${qs.toString()}`
}

export type StoredShopeeToken = {
  env: 'sandbox' | 'production'
  shop_id: number
  access_token: string
  refresh_token: string
  access_token_expires_at: string
  refresh_token_expires_at: string | null
  updated_at: string
}

async function simpanTokenKeDb(params: {
  env: 'sandbox' | 'production'
  shopId: number
  accessToken: string
  refreshToken: string
  expireInSeconds: number
}): Promise<StoredShopeeToken> {
  const now = Date.now()
  const accessExp = new Date(now + Math.max(60, params.expireInSeconds) * 1000).toISOString()
  // Refresh token Shopee v2 umumnya berlaku 30 hari
  const refreshExp = new Date(now + 30 * 24 * 3600 * 1000).toISOString()
  const updatedAt = new Date(now).toISOString()

  const row: StoredShopeeToken = {
    env: params.env,
    shop_id: params.shopId,
    access_token: params.accessToken,
    refresh_token: params.refreshToken,
    access_token_expires_at: accessExp,
    refresh_token_expires_at: refreshExp,
    updated_at: updatedAt,
  }

  const admin = createAdminClient()
  const { error } = await admin.from('shopee_tokens').upsert({ id: 1, ...row }, { onConflict: 'id' })
  if (error) throw new Error('Token Shopee didapat, tetapi gagal disimpan ke database: ' + error.message)
  return row
}

/** Membaca status koneksi token di database (aman untuk tampilan status UI). */
export async function getStoredShopeeTokenInfo(): Promise<{
  connected: boolean
  source: 'database' | 'env' | 'none'
  env?: string
  shopId?: number
  accessTokenExpiresAt?: string
  updatedAt?: string
}> {
  const cfg = getShopeeConfig()
  if (cfg.env === 'mock') return { connected: true, source: 'none', env: 'mock' }

  const admin = createAdminClient()
  const { data } = await admin
    .from('shopee_tokens')
    .select('env, shop_id, access_token_expires_at, updated_at')
    .eq('id', 1)
    .maybeSingle()

  if (data && data.env === cfg.env) {
    return {
      connected: true,
      source: 'database',
      env: data.env as string,
      shopId: Number(data.shop_id),
      accessTokenExpiresAt: data.access_token_expires_at as string,
      updatedAt: data.updated_at as string,
    }
  }

  if (cfg.shopId && cfg.accessToken && cfg.refreshToken) {
    return {
      connected: true,
      source: 'env',
      env: cfg.env,
      shopId: cfg.shopId,
    }
  }

  return { connected: false, source: 'none', env: cfg.env }
}

/**
 * Menukar `code` dan `shop_id` hasil callback OAuth menjadi access_token & refresh_token
 * melalui POST /api/v2/auth/token/get, lalu menyimpannya ke tabel shopee_tokens.
 */
export async function exchangeCodeForToken(code: string, shopId: number): Promise<StoredShopeeToken> {
  const cfg = getShopeeConfig()
  const { host, partnerId, partnerKey } = assertPartnerCredentials(cfg)
  const timestamp = Math.floor(Date.now() / 1000)
  const sign = signShopeePublic(partnerId, partnerKey, SHOPEE_PATHS.tokenGet, timestamp)

  const url = `${host}${SHOPEE_PATHS.tokenGet}?partner_id=${partnerId}&timestamp=${timestamp}&sign=${sign}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, shop_id: shopId, partner_id: partnerId }),
    signal: AbortSignal.timeout(20_000),
  })

  const json = (await res.json()) as ShopeeTokenResponse
  if (!res.ok || json.error || !json.access_token || !json.refresh_token) {
    throw new Error(`Gagal menukar kode OAuth Shopee: ${json.error || res.status} - ${json.message || 'tidak ada detail'}`)
  }

  return simpanTokenKeDb({
    env: cfg.env as 'sandbox' | 'production',
    shopId,
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expireInSeconds: json.expire_in ?? 14_400,
  })
}

/**
 * Memperbarui access_token menggunakan refresh_token melalui POST /api/v2/auth/access_token/get.
 * Token baru otomatis disimpan kembali ke tabel shopee_tokens agar bertahan di serverless Vercel.
 */
export async function refreshShopeeAccessToken(override?: { shopId: number; refreshToken: string }): Promise<StoredShopeeToken> {
  const cfg = getShopeeConfig()
  const { host, partnerId, partnerKey } = assertPartnerCredentials(cfg)

  let shopId = override?.shopId ?? null
  let refreshToken = override?.refreshToken ?? ''

  if (!shopId || !refreshToken) {
    const admin = createAdminClient()
    const { data } = await admin.from('shopee_tokens').select('env, shop_id, refresh_token').eq('id', 1).maybeSingle()
    if (data && data.env === cfg.env && data.refresh_token) {
      shopId = Number(data.shop_id)
      refreshToken = String(data.refresh_token)
    } else if (cfg.shopId && cfg.refreshToken) {
      shopId = cfg.shopId
      refreshToken = cfg.refreshToken
    }
  }

  if (!shopId || !refreshToken) {
    throw new Error('Belum ada Shop ID atau Refresh Token Shopee. Hubungkan toko terlebih dahulu lewat tombol OAuth.')
  }

  const timestamp = Math.floor(Date.now() / 1000)
  const sign = signShopeePublic(partnerId, partnerKey, SHOPEE_PATHS.tokenRefresh, timestamp)
  const url = `${host}${SHOPEE_PATHS.tokenRefresh}?partner_id=${partnerId}&timestamp=${timestamp}&sign=${sign}`

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      refresh_token: refreshToken,
      shop_id: shopId,
      partner_id: partnerId,
    }),
    signal: AbortSignal.timeout(20_000),
  })

  const json = (await res.json()) as ShopeeTokenResponse
  if (!res.ok || json.error || !json.access_token || !json.refresh_token) {
    throw new Error(`Gagal refresh token Shopee: ${json.error || res.status} - ${json.message || 'silakan hubungkan ulang toko'}`)
  }

  return simpanTokenKeDb({
    env: cfg.env as 'sandbox' | 'production',
    shopId,
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expireInSeconds: json.expire_in ?? 14_400,
  })
}

/**
 * Mengambil pasangan { shopId, accessToken } yang siap pakai.
 * Urutan sumber: tabel shopee_tokens (otomatis refresh jika < 5 menit lagi kedaluwarsa) -> fallback .env.
 */
export async function getValidShopeeSession(): Promise<{ shopId: number; accessToken: string }> {
  const cfg = getShopeeConfig()
  assertPartnerCredentials(cfg)

  const admin = createAdminClient()
  const { data } = await admin
    .from('shopee_tokens')
    .select('env, shop_id, access_token, refresh_token, access_token_expires_at')
    .eq('id', 1)
    .maybeSingle()

  if (data && data.env === cfg.env) {
    const expMs = new Date(String(data.access_token_expires_at)).getTime()
    // Refresh otomatis jika token habis dalam 5 menit ke depan
    if (Number.isNaN(expMs) || expMs - Date.now() < 5 * 60_000) {
      const refreshed = await refreshShopeeAccessToken({
        shopId: Number(data.shop_id),
        refreshToken: String(data.refresh_token),
      })
      return { shopId: refreshed.shop_id, accessToken: refreshed.access_token }
    }
    return { shopId: Number(data.shop_id), accessToken: String(data.access_token) }
  }

  if (cfg.shopId && cfg.accessToken) {
    return { shopId: cfg.shopId, accessToken: cfg.accessToken }
  }

  if (cfg.shopId && cfg.refreshToken) {
    const refreshed = await refreshShopeeAccessToken({ shopId: cfg.shopId, refreshToken: cfg.refreshToken })
    return { shopId: refreshed.shop_id, accessToken: refreshed.access_token }
  }

  throw new Error(
    `Toko Shopee belum terhubung untuk mode ${cfg.env.toUpperCase()}. Klik "Hubungkan Toko Shopee" atau isi SHOPEE_SHOP_ID & SHOPEE_ACCESS_TOKEN di .env.local.`
  )
}
