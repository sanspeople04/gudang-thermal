/** Seri penomoran dokumen berupa teks bebas. Contoh nomor: INV-JAGAT-0054, FKT-SPPG-0012 */
export const MIN_SERI = 2
export const MAKS_SERI = 20

/** Huruf besar, hanya huruf dan angka (sama persis dengan aturan di database). */
export const normalisasiSeri = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const seriValid = (s: string) => s.length >= MIN_SERI && s.length <= MAKS_SERI

export const formatNomor = (jenis: 'INV' | 'FKT', seri: string, n: number) =>
  `${jenis}-${seri}-${String(n).padStart(4, '0')}`

/** Satu seri: nomor yang AKAN dipakai berikutnya dan putaran ke berapa (bertambah setiap reset). */
export type InfoSeri = { name: string; berikut: number; epoch: number }
