'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AksiHasil } from '@/lib/types'

const buatSchema = z.object({
  full_name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
  email: z.email('Format email tidak valid'),
  password: z.string().min(6, 'Password minimal 6 karakter').max(72, 'Password maksimal 72 karakter'),
  role: z.enum(['owner', 'admin'], { error: 'Pilih role' }),
})

const ubahRoleSchema = z.object({
  id: z.guid(),
  role: z.enum(['owner', 'admin']),
})

export async function buatPenggunaAction(input: unknown): Promise<AksiHasil> {
  const me = await assertRole(['owner'])
  if (!me) return { ok: false, message: 'Hanya owner yang boleh menambah akun.' }

  const parsed = buatSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, message: 'Periksa kembali isian form.', errors: z.flattenError(parsed.error).fieldErrors }
  }
  const d = parsed.data

  const admin = createAdminClient()
  const { data, error } = await admin.auth.admin.createUser({
    email: d.email,
    password: d.password,
    email_confirm: true,
    user_metadata: { full_name: d.full_name },
  })
  if (error || !data.user) {
    const already = error?.message.toLowerCase().includes('already')
    return { ok: false, message: already ? 'Email sudah terdaftar.' : (error?.message ?? 'Gagal membuat akun.') }
  }

  const { error: pErr } = await admin
    .from('profiles')
    .upsert({ id: data.user.id, role: d.role, full_name: d.full_name })
  if (pErr) return { ok: false, message: 'Akun dibuat, tetapi profil gagal disimpan: ' + pErr.message }

  revalidatePath('/pengguna')
  return { ok: true, message: `Akun ${d.email} berhasil dibuat sebagai ${d.role}.` }
}

export async function ubahRoleAction(input: unknown): Promise<AksiHasil> {
  const me = await assertRole(['owner'])
  if (!me) return { ok: false, message: 'Hanya owner yang boleh mengubah role.' }

  const parsed = ubahRoleSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Data tidak valid.' }
  const { id, role } = parsed.data

  if (id === me.id) return { ok: false, message: 'Role akun Anda sendiri tidak bisa diubah.' }

  const admin = createAdminClient()
  const { data: target } = await admin.from('profiles').select('role').eq('id', id).maybeSingle()
  if (!target) return { ok: false, message: 'Profil pengguna tidak ditemukan.' }

  if (target.role === 'owner' && role === 'admin') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner')
    if ((count ?? 0) <= 1) return { ok: false, message: 'Minimal harus ada satu owner.' }
  }

  const { error } = await admin.from('profiles').update({ role }).eq('id', id)
  if (error) return { ok: false, message: error.message }

  revalidatePath('/pengguna')
  return { ok: true, message: 'Role diperbarui.' }
}

export async function ubahNamaPenggunaAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mengubah nama akun.' }
  const p = z
    .object({
      id: z.guid(),
      full_name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
    })
    .safeParse(input)
  if (!p.success) return { ok: false, message: 'Nama harus 2 sampai 80 karakter.' }

  const admin = createAdminClient()
  const { error } = await admin.from('profiles').update({ full_name: p.data.full_name }).eq('id', p.data.id)
  if (error) return { ok: false, message: error.message }
  await admin.auth.admin.updateUserById(p.data.id, { user_metadata: { full_name: p.data.full_name } })

  revalidatePath('/pengguna')
  return { ok: true, message: 'Nama pengguna diperbarui.' }
}

export async function resetPasswordPenggunaAction(input: unknown): Promise<AksiHasil> {
  if (!(await assertRole(['owner']))) return { ok: false, message: 'Hanya owner yang boleh mereset password.' }
  const p = z
    .object({
      id: z.guid(),
      password: z.string().min(6, 'Password baru minimal 6 karakter').max(72, 'Password maksimal 72 karakter'),
    })
    .safeParse(input)
  if (!p.success) return { ok: false, message: 'Password baru minimal 6 karakter.' }

  const admin = createAdminClient()
  const { error } = await admin.auth.admin.updateUserById(p.data.id, { password: p.data.password })
  if (error) return { ok: false, message: error.message }

  return { ok: true, message: 'Password berhasil diperbarui.' }
}

/** Nonaktifkan (ban) atau aktifkan kembali akses login akun tanpa menghapus riwayat audit. */
export async function toggleAktifPenggunaAction(input: unknown): Promise<AksiHasil> {
  const me = await assertRole(['owner'])
  if (!me) return { ok: false, message: 'Hanya owner yang boleh menonaktifkan akun.' }
  const p = z.object({ id: z.guid(), nonaktifkan: z.boolean() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Data tidak valid.' }
  if (p.data.id === me.id) return { ok: false, message: 'Akun Anda sendiri tidak bisa dinonaktifkan.' }

  const admin = createAdminClient()
  if (p.data.nonaktifkan) {
    const { data: target } = await admin.from('profiles').select('role').eq('id', p.data.id).maybeSingle()
    if (target?.role === 'owner') {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner')
      if ((count ?? 0) <= 1) return { ok: false, message: 'Minimal harus ada satu owner aktif.' }
    }
  }

  const { error } = await admin.auth.admin.updateUserById(p.data.id, {
    ban_duration: p.data.nonaktifkan ? '876000h' : 'none',
  })
  if (error) return { ok: false, message: error.message }

  revalidatePath('/pengguna')
  return { ok: true, message: p.data.nonaktifkan ? 'Akun dinonaktifkan (tidak bisa login).' : 'Akun diaktifkan kembali.' }
}

/** Hapus akun permanen jika belum punya jejak transaksi/stok/dokumen/biaya. */
export async function hapusPenggunaAction(input: unknown): Promise<AksiHasil> {
  const me = await assertRole(['owner'])
  if (!me) return { ok: false, message: 'Hanya owner yang boleh menghapus akun.' }
  const p = z.object({ id: z.guid() }).safeParse(input)
  if (!p.success) return { ok: false, message: 'Data tidak valid.' }
  if (p.data.id === me.id) return { ok: false, message: 'Akun Anda sendiri tidak bisa dihapus.' }

  const admin = createAdminClient()
  const { data: target } = await admin.from('profiles').select('role').eq('id', p.data.id).maybeSingle()
  if (target?.role === 'owner') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner')
    if ((count ?? 0) <= 1) return { ok: false, message: 'Minimal harus ada satu owner.' }
  }

  // Hapus profil lebih dulu; jika sudah dipakai di audit (FK), Postgres akan menolak dengan 23503
  const { error: pErr } = await admin.from('profiles').delete().eq('id', p.data.id)
  if (pErr) {
    if (pErr.code === '23503') {
      return {
        ok: false,
        message: 'Akun ini sudah memiliki riwayat pencatatan transaksi/stok. Gunakan tombol "Nonaktifkan" agar riwayat audit tetap utuh.',
      }
    }
    return { ok: false, message: pErr.message }
  }

  const { error: uErr } = await admin.auth.admin.deleteUser(p.data.id)
  if (uErr) return { ok: false, message: uErr.message }

  revalidatePath('/pengguna')
  return { ok: true, message: 'Akun berhasil dihapus.' }
}
