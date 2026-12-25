import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { buildShopeeAuthUrl } from '@/lib/shopee/auth'
import { getShopeeEnv } from '@/lib/shopee/config'

/** Memulai alur OAuth Shopee Open Platform v2 (/api/v2/shop/auth_partner). Hanya owner. */
export async function GET(req: Request) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'owner') {
    return NextResponse.redirect(new URL('/dashboard?akses=ditolak', req.url))
  }

  if (getShopeeEnv() === 'mock') {
    return NextResponse.redirect(
      new URL('/shopee?auth=error&msg=' + encodeURIComponent('Mode masih SIMULASI (mock). Ubah SHOPEE_ENV ke sandbox atau production dulu.'), req.url)
    )
  }

  try {
    const origin = new URL(req.url).origin
    const fallbackRedirect = `${origin}/api/shopee/callback`
    const url = buildShopeeAuthUrl(process.env.SHOPEE_REDIRECT_URL?.trim() || fallbackRedirect)
    return NextResponse.redirect(url)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Gagal membuat tautan otorisasi Shopee.'
    return NextResponse.redirect(new URL('/shopee?auth=error&msg=' + encodeURIComponent(msg), req.url))
  }
}
