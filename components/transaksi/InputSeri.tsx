'use client'

import { useId } from 'react'
import { GalatField, inputCls, labelCls } from '@/components/ui'
import { MAKS_SERI, MIN_SERI, formatNomor, normalisasiSeri, seriValid, type InfoSeri } from '@/lib/seri'

/**
 * Isian teks nama seri dokumen (bukan dropdown). Yang diketik langsung menjadi bagian nomor:
 * INV-(nama seri)-(nomor otomatis). Saran nama yang sudah ada muncul saat mengetik.
 */
export default function InputSeri({
  value,
  onChange,
  daftarSeri,
  disabled,
  errors,
  ringkas = false,
}: {
  value: string
  onChange: (v: string) => void
  daftarSeri: InfoSeri[]
  disabled?: boolean
  errors?: string[]
  ringkas?: boolean
}) {
  const listId = useId()
  const norm = normalisasiSeri(value)
  const ada = daftarSeri.find((s) => s.name === norm)
  const nomor = ada ? ada.berikut : 1

  let pratinjau: React.ReactNode
  if (norm === '') {
    pratinjau = 'Ketik nama seri, mis. jagat atau sppg. Nama ini menjadi bagian dari nomor invoice dan faktur.'
  } else if (!seriValid(norm)) {
    pratinjau = `Nama seri harus ${MIN_SERI} sampai ${MAKS_SERI} huruf atau angka.`
  } else {
    pratinjau = (
      <>
        {ada ? 'Nomor berikutnya: ' : <strong className="text-primary">Seri baru, mulai dari 1: </strong>}
        <span className="font-mono">{formatNomor('INV', norm, nomor)}</span> dan{' '}
        <span className="font-mono">{formatNomor('FKT', norm, nomor)}</span>.
      </>
    )
  }

  return (
    <div className="flex flex-col gap-1 md:col-span-2">
      <label className={labelCls} htmlFor={listId + '-in'}>Nama seri dokumen</label>
      <input
        id={listId + '-in'}
        className={`${inputCls} uppercase`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={listId}
        placeholder="mis. jagat, sppg, community"
        maxLength={40}
        autoComplete="off"
        autoCapitalize="characters"
        disabled={disabled}
      />
      <datalist id={listId}>
        {daftarSeri.map((s) => (
          <option key={s.name} value={s.name} />
        ))}
      </datalist>
      <GalatField msgs={errors} />
      <p className={ringkas ? 'text-[12px] text-secondary' : 'text-[13px] text-secondary border-l-4 border-accent bg-page px-3 py-2'}>
        {pratinjau}
        {!ringkas && ' Invoice dan faktur dibuat otomatis, lengkap dengan PDF di menu Arsip.'}
      </p>
    </div>
  )
}
