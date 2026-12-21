'use client'

import { useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import {
  hapusPenggunaAction,
  resetPasswordPenggunaAction,
  toggleAktifPenggunaAction,
  ubahNamaPenggunaAction,
} from '@/app/actions/pengguna'
import type { AksiHasil } from '@/lib/types'
import { inputCls, Pesan } from '@/components/ui'

export default function AksiPengguna({
  id,
  fullName,
  isSelf,
  isBanned,
}: {
  id: string
  fullName: string
  isSelf: boolean
  isBanned: boolean
}) {
  const [panel, setPanel] = useState<'none' | 'nama' | 'password' | 'hapus'>('none')
  const [nama, setNama] = useState(fullName)
  const [password, setPassword] = useState('')
  const [hasil, setHasil] = useState<AksiHasil | null>(null)
  const [pending, startTransition] = useTransition()

  const btn = 'border border-primary px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-primary hover:text-page disabled:opacity-60'

  const simpanNama = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await ubahNamaPenggunaAction({ id, full_name: nama })
      setHasil(r)
      if (r.ok) setPanel('none')
    })
  }

  const simpanPassword = (e: React.FormEvent) => {
    e.preventDefault()
    setHasil(null)
    startTransition(async () => {
      const r = await resetPasswordPenggunaAction({ id, password })
      setHasil(r)
      if (r.ok) {
        setPassword('')
        setPanel('none')
      }
    })
  }

  const toggleBan = () => {
    setHasil(null)
    startTransition(async () => {
      setHasil(await toggleAktifPenggunaAction({ id, nonaktifkan: !isBanned }))
    })
  }

  const hapus = () => {
    setHasil(null)
    startTransition(async () => {
      const r = await hapusPenggunaAction({ id })
      setHasil(r)
      if (!r.ok) setPanel('none')
    })
  }

  return (
    <div className="flex flex-col gap-1.5 items-start">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={btn} disabled={pending} onClick={() => { setPanel((p) => (p === 'nama' ? 'none' : 'nama')); setHasil(null) }}>
          Ubah nama
        </button>
        <button type="button" className={btn} disabled={pending} onClick={() => { setPanel((p) => (p === 'password' ? 'none' : 'password')); setHasil(null) }}>
          Reset sandi
        </button>
        {!isSelf && (
          <>
            <button type="button" className={btn} disabled={pending} onClick={toggleBan}>
              {isBanned ? 'Aktifkan' : 'Nonaktifkan'}
            </button>
            <button
              type="button"
              className={`${btn} !border-danger !text-danger hover:!bg-danger hover:!text-page`}
              disabled={pending}
              onClick={() => { setPanel((p) => (p === 'hapus' ? 'none' : 'hapus')); setHasil(null) }}
            >
              Hapus
            </button>
          </>
        )}
      </div>

      {panel === 'nama' && (
        <form onSubmit={simpanNama} className="flex gap-1 items-center flex-wrap">
          <input className={`${inputCls} !w-44 !py-1 text-[12px]`} value={nama} onChange={(e) => setNama(e.target.value)} disabled={pending} />
          <button type="submit" disabled={pending} className={btn}>
            {pending && <Loader2 size={11} className="animate-spin inline mr-1" />}Simpan
          </button>
        </form>
      )}

      {panel === 'password' && (
        <form onSubmit={simpanPassword} className="flex gap-1 items-center flex-wrap">
          <input
            type="password"
            autoComplete="new-password"
            placeholder="Password baru (min 6)"
            className={`${inputCls} !w-44 !py-1 text-[12px] font-mono`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={pending}
          />
          <button type="submit" disabled={pending || password.length < 6} className={btn}>
            {pending && <Loader2 size={11} className="animate-spin inline mr-1" />}Simpan
          </button>
        </form>
      )}

      {panel === 'hapus' && (
        <div className="flex gap-1 items-center">
          <button type="button" disabled={pending} onClick={hapus} className="border border-danger bg-danger text-page px-2 py-1 text-[11px] font-condensed uppercase">
            Ya, hapus permanen
          </button>
          <button type="button" disabled={pending} onClick={() => setPanel('none')} className={btn}>
            Batal
          </button>
        </div>
      )}

      {hasil && (
        <div className="max-w-[260px]">
          <Pesan ok={hasil.ok}>{hasil.message}</Pesan>
        </div>
      )}
    </div>
  )
}
