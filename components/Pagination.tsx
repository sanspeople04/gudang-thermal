import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function Pagination({
  basePath,
  page,
  total,
  size,
  params = {},
  pageParam = 'page',
}: {
  basePath: string
  page: number
  total: number
  size: number
  params?: Record<string, string | undefined>
  pageParam?: string
}) {
  const totalHalaman = Math.max(1, Math.ceil(total / size))
  if (total === 0 && page === 1) return null

  const href = (p: number) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v) sp.set(k, v)
    }
    sp.set(pageParam, String(p))
    return `${basePath}?${sp.toString()}`
  }

  const cls = 'border border-primary px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider flex items-center gap-1 hover:bg-primary hover:text-page'
  const dis = 'border border-primary px-3 py-1.5 font-condensed uppercase text-[12px] tracking-wider flex items-center gap-1 opacity-40'

  return (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <p className="text-[13px] text-secondary">
        {total.toLocaleString('id-ID')} data · halaman {page} dari {totalHalaman}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={cls}><ChevronLeft size={14} /> Sebelumnya</Link>
        ) : (
          <span className={dis}><ChevronLeft size={14} /> Sebelumnya</span>
        )}
        {page < totalHalaman ? (
          <Link href={href(page + 1)} className={cls}>Berikutnya <ChevronRight size={14} /></Link>
        ) : (
          <span className={dis}>Berikutnya <ChevronRight size={14} /></span>
        )}
      </div>
    </div>
  )
}
