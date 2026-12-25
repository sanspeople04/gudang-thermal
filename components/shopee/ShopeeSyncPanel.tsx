'use client'

import { useState, useTransition } from 'react'
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { refreshTokenShopeeAction, sinkronShopeeAction, type SinkronHasil } from '@/app/actions/shopee'
import type { ShopeeEnv } from '@/lib/shopee/types'
import { btnPrimary, inputCls, labelCls, Pesan } from '@/components/ui'

export default function ShopeeSyncPanel({
  env,
  isOwner,
  canConnectOAuth,
  isConnected,
}: {
  env: ShopeeEnv
  isOwner: boolean
  canConnectOAuth: boolean
  isConnected: boolean
}) {
  const [days, setDays] = useState('7')
  const [hasil, setHasil] = useState<SinkronHasil | null>(null)
  const [tokenMsg, setTokenMsg] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const [pendingToken, startToken] = useTransition()

  const jalankanSync = () => {
    setHasil(null)
    startTransition(async () => {
      const r = await sinkronShopeeAction({ days: Number(days) })
      setHasil(r)
    })
  }

  const refreshToken = () => {
    setTokenMsg(null)
    startToken(async () => {
      const r = await refreshTokenShopeeAction()
      setTokenMsg({ ok: r.ok, message: r.message })
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1 w-full sm:w-52">
          <label className={labelCls} htmlFor="shopee-days">Rentang tarikan pesanan</label>
          <select
            id="shopee-days"
            className={inputCls}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            disabled={pending}
          >
            <option value="1">1 hari terakhir</option>
            <option value="3">3 hari terakhir</option>
            <option value="7">7 hari terakhir</option>
            <option value="14">14 hari terakhir (maks)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={jalankanSync}
          disabled={pending}
          className={`${btnPrimary} flex items-center justify-center gap-2`}
        >
          {pending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          Sinkronisasi Transaksi Shopee
        </button>

        {isOwner && env !== 'mock' && (
          <div className="flex flex-wrap gap-2">
            {canConnectOAuth && (
              <a
                href="/api/shopee/auth"
                className="border border-primary px-3 py-3 font-condensed uppercase text-[12px] tracking-wider inline-flex items-center gap-1.5 hover:bg-primary hover:text-page"
              >
                <ExternalLink size={14} /> {isConnected ? 'Hubungkan Ulang Toko' : 'Hubungkan Toko Shopee'}
              </a>
            )}
            {isConnected && (
              <button
                type="button"
                onClick={refreshToken}
                disabled={pendingToken}
                className="border border-primary px-3 py-3 font-condensed uppercase text-[12px] tracking-wider inline-flex items-center gap-1.5 hover:bg-primary hover:text-page disabled:opacity-60"
              >
                {pendingToken && <Loader2 size={14} className="animate-spin" />} Refresh Token
              </button>
            )}
          </div>
        )}
      </div>

      <p className="text-[12px] text-secondary">
        Menarik pesanan berstatus <span className="font-mono font-semibold text-primary">COMPLETED</span>, mencocokkan SKU Shopee ke produk lokal,
        memotong stok otomatis, dan menerbitkan Invoice &amp; Faktur seri <span className="font-mono">SHOPEE</span> (status lunas).
        Pesanan dengan <span className="font-mono">order_sn</span> yang sama otomatis dilewati agar stok tidak pernah terpotong dua kali.
      </p>

      {tokenMsg && <Pesan ok={tokenMsg.ok}>{tokenMsg.message}</Pesan>}

      {hasil && (
        <div className="flex flex-col gap-3">
          <Pesan ok={hasil.ok}>{hasil.message}</Pesan>

          {hasil.summary && hasil.summary.unmappedSkus.length > 0 && (
            <div className="border-l-4 border-accent bg-page p-3 text-[13px] flex flex-col gap-1">
              <p className="font-condensed uppercase text-[12px] tracking-wider font-semibold">
                SKU Shopee belum dipetakan ({hasil.summary.unmappedSkus.length})
              </p>
              {hasil.summary.unmappedSkus.map((u, idx) => (
                <p key={idx}>
                  <span className="font-mono font-semibold">{u.shopee_sku}</span> — {u.item_name}{' '}
                  <span className="text-secondary text-[12px]">(Order #{u.order_sn})</span>
                </p>
              ))}
              <p className="text-[12px] text-secondary mt-1">
                Tambahkan kode SKU di atas pada panel Pemetaan SKU di bawah, lalu klik Sinkronisasi lagi.
              </p>
            </div>
          )}

          {hasil.summary && hasil.summary.details.length > 0 && (
            <div className="border border-divider bg-page p-3 text-[12px] flex flex-col gap-1">
              <p className="font-condensed uppercase tracking-wider text-secondary">Rincian tarikan barusan:</p>
              {hasil.summary.details.map((d, i) => (
                <p key={i} className="font-mono">
                  #{d.order_sn} ·{' '}
                  <span className={d.result === 'imported' ? 'text-primary font-semibold' : d.result === 'failed' ? 'text-danger font-semibold' : 'text-secondary'}>
                    {d.result === 'imported' ? 'MASUK' : d.result === 'skipped_duplicate' ? 'DUPLIKAT (DILEWATI)' : 'GAGAL'}
                  </span>
                  {d.reason ? <span className="font-sans text-secondary"> — {d.reason}</span> : null}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
