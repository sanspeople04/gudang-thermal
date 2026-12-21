'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { hapusPelangganAction } from '@/app/actions/pelanggan'

export default function HapusPelanggan({ id, redirectToList = false }: { id: string; redirectToList?: boolean }) {
  const router = useRouter()
  const [yakin, setYakin] = useState(false)
  const [pesan, setPesan] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const btn = 'border border-danger text-danger px-2 py-1 text-[11px] font-condensed uppercase tracking-wider hover:bg-danger hover:text-page disabled:opacity-60'

  const hapus = () => {
    setPesan(null)
    startTransition(async () => {
      const r = await hapusPelangganAction({ id })
      if (!r.ok) {
        setPesan(r.message)
        setYakin(false)
      } else if (redirectToList) {
        router.push('/pelanggan')
      } else {
        router.refresh()
      }
    })
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {!yakin ? (
        <button type="button" className={btn} onClick={() => setYakin(true)} disabled={pending}>
          Hapus
        </button>
      ) : (
        <div className="flex gap-1">
          <button type="button" className={`${btn} bg-danger text-page`} onClick={hapus} disabled={pending}>
            Ya, hapus
          </button>
          <button
            type="button"
            className="border border-primary px-2 py-1 text-[11px] font-condensed uppercase"
            onClick={() => setYakin(false)}
            disabled={pending}
          >
            Batal
          </button>
        </div>
      )}
      {pesan && <p className="text-[11px] text-danger max-w-[260px]">{pesan}</p>}
    </div>
  )
}
