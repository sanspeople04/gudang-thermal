import { createClient } from '@/lib/supabase/server'
import type { InfoSeri } from '@/lib/seri'

/** Daftar seri yang sudah ada beserta nomor berikutnya (nomor terakhir terpakai + 1). */
export async function ambilDaftarSeri(): Promise<InfoSeri[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('doc_series_list').select('name, last_number, epoch').order('name')
  return ((data ?? []) as { name: string; last_number: number; epoch: number }[]).map((r) => ({
    name: r.name,
    berikut: r.last_number + 1,
    epoch: r.epoch,
  }))
}
