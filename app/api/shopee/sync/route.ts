import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth'
import { getShopeeConfig } from '@/lib/shopee/config'
import { syncShopeeOrders } from '@/lib/shopee/sync'

/**
 * Endpoint sinkronisasi transaksi Shopee:
 *   POST /api/shopee/sync?days=7
 *
 * Dapat dipanggil oleh:
 *   1. Pengguna login (owner / admin) lewat sesi browser
 *   2. Cron job otomatis menggunakan header:
 *        Authorization: Bearer <SHOPEE_SYNC_SECRET>
 */
export async function POST(req: Request) {
  const cfg = getShopeeConfig()
  const authHeader = req.headers.get('authorization') ?? ''
  const isCron = Boolean(cfg.syncSecret && authHeader === `Bearer ${cfg.syncSecret}`)

  let actorId: string | null = null
  if (!isCron) {
    const user = await getCurrentUser()
    if (!user?.role) {
      return NextResponse.json({ ok: false, message: 'Tidak berwenang.' }, { status: 401 })
    }
    actorId = user.id
  }

  const u = new URL(req.url)
  const days = Math.min(14, Math.max(1, Math.floor(Number(u.searchParams.get('days')) || 7)))

  const summary = await syncShopeeOrders({
    days,
    triggerType: isCron ? 'cron' : 'manual',
    actorId,
  })

  revalidatePath('/', 'layout')
  return NextResponse.json(summary, { status: summary.ok ? 200 : 500 })
}
