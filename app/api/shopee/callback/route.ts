import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { exchangeCodeForToken } from '@/lib/shopee/auth'

/**
 * Callback OAuth dari Shopee Open Platform:
 *   GET /api/shopee/callback?code=xxxx&shop_id=123456
 * Menukar `code` menjadi access_token + refresh_token lalu menyimpannya di tabel shopee_tokens.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'owner') {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const u = new URL(req.url)
  const code = (u.searchParams.get('code') ?? '').trim()
  const shopIdRaw = (u.searchParams.get('shop_id') ?? '').trim()

  if (!code || !/^\d+$/.test(shopIdRaw)) {
    return NextResponse.redirect(
      new URL('/shopee?auth=error&msg=' + encodeURIComponent('Parameter code atau shop_id dari Shopee tidak lengkap.'), req.url)
    )
  }

  try {
    await exchangeCodeForToken(code, Number(shopIdRaw))
    return NextResponse.redirect(new URL('/shopee?auth=ok', req.url))
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Gagal menukar token OAuth Shopee.'
    return NextResponse.redirect(new URL('/shopee?auth=error&msg=' + encodeURIComponent(msg), req.url))
  }
}
