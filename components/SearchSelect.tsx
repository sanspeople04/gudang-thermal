'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { inputCls } from '@/components/ui'

export type SelectOption = {
  value: string
  label: string
  sublabel?: string
  disabled?: boolean
}

/**
 * Dropdown dengan kotak pencarian cepat (tanpa dependensi tambahan).
 * Nyaman dipakai untuk daftar pelanggan/produk yang puluhan hingga ratusan baris.
 */
export default function SearchSelect({
  options,
  value,
  onChange,
  placeholder = 'Pilih…',
  searchPlaceholder = 'Ketik untuk mencari…',
  disabled = false,
  ariaLabel,
  className = '',
}: {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  disabled?: boolean
  ariaLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || (o.sublabel?.toLowerCase().includes(q) ?? false)
    )
  }, [options, query])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    const t = setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      clearTimeout(t)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pilih = (v: string) => {
    onChange(v)
    setOpen(false)
    setQuery('')
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`${inputCls} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${selected ? 'text-primary' : 'text-secondary'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selected && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Kosongkan pilihan"
              onClick={(e) => {
                e.stopPropagation()
                onChange('')
                setQuery('')
              }}
              className="p-0.5 text-secondary hover:text-danger"
            >
              <X size={14} />
            </span>
          )}
          <ChevronDown size={16} className={`text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {open && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-surface border border-primary shadow-sm max-h-64 flex flex-col">
          <div className="p-2 border-b border-divider flex items-center gap-2 bg-page">
            <Search size={14} className="text-secondary shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-[13px] focus:outline-none"
            />
          </div>
          <div className="overflow-y-auto flex-1">
            {filtered.length === 0 ? (
              <p className="p-3 text-[13px] text-secondary">Tidak ada yang cocok.</p>
            ) : (
              filtered.map((o) => {
                const aktif = o.value === value
                return (
                  <button
                    key={o.value}
                    type="button"
                    disabled={o.disabled}
                    onClick={() => pilih(o.value)}
                    className={`w-full text-left px-3 py-2 text-[13px] border-b border-divider/40 last:border-b-0 flex flex-col ${
                      aktif ? 'bg-accent/25 font-medium' : 'hover:bg-page'
                    } ${o.disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
                  >
                    <span>{o.label}</span>
                    {o.sublabel && <span className="text-[11px] text-secondary">{o.sublabel}</span>}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
