import { Users } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { tanggalWaktu } from '@/lib/format'
import FormPengguna from '@/components/pengguna/FormPengguna'
import RoleSelect from '@/components/pengguna/RoleSelect'
import AksiPengguna from '@/components/pengguna/AksiPengguna'
import { Tabel, Baris, Sel } from '@/components/tabel'

type ProfileRow = { id: string; role: 'owner' | 'admin'; full_name: string }

export default async function PenggunaPage() {
  const me = await requireRole(['owner'])

  const admin = createAdminClient()
  const [{ data: profiles }, { data: authData }] = await Promise.all([
    admin.from('profiles').select('id, role, full_name').order('created_at'),
    admin.auth.admin.listUsers({ perPage: 200 }),
  ])

  const users = authData?.users ?? []
  const profileMap = new Map(((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p]))
  const nowMs = Date.now()
  const rows = users
    .map((u) => {
      const bannedUntil = (u as { banned_until?: string | null }).banned_until
      const isBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > nowMs)
      return { u, p: profileMap.get(u.id), isBanned }
    })
    .sort((a, b) => (a.u.created_at ?? '').localeCompare(b.u.created_at ?? ''))

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div className="border-b border-divider pb-4">
        <h2 className="font-condensed uppercase text-2xl tracking-wider flex items-center gap-2"><Users size={24} /> Kelola Akun</h2>
        <p className="text-[13px] text-secondary mt-1">Hanya owner. Anda dapat menambah akun, mengubah nama/role, mereset sandi, atau menonaktifkan akun.</p>
      </div>

      <section className="bg-surface border border-divider">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary p-4">Daftar akun</h3>
        <div className="overflow-x-auto">
          <Tabel heads={['Nama', 'Email', 'Role', 'Login terakhir', 'Aksi']}>
            {rows.map(({ u, p, isBanned }) => (
              <Baris key={u.id} className={isBanned ? 'opacity-65' : ''}>
                <Sel label="Nama">
                  {p?.full_name ?? <span className="text-danger">belum ada profil</span>}
                  {u.id === me.id && <span className="text-secondary"> (Anda)</span>}
                  {isBanned && (
                    <span className="ml-2 text-[11px] border border-danger text-danger px-1.5 py-0.5 uppercase">nonaktif</span>
                  )}
                </Sel>
                <Sel label="Email" className="font-mono text-[13px]">{u.email}</Sel>
                <Sel label="Role">{p ? <RoleSelect id={u.id} role={p.role} disabled={u.id === me.id} /> : '-'}</Sel>
                <Sel label="Login terakhir" className="lg:whitespace-nowrap">
                  {u.last_sign_in_at ? tanggalWaktu(u.last_sign_in_at) : 'belum pernah'}
                </Sel>
                <Sel label="Aksi">
                  {p ? (
                    <AksiPengguna id={u.id} fullName={p.full_name} isSelf={u.id === me.id} isBanned={isBanned} />
                  ) : (
                    '-'
                  )}
                </Sel>
              </Baris>
            ))}
          </Tabel>
        </div>
      </section>

      <section className="bg-surface border border-divider p-4 md:p-6">
        <h3 className="font-condensed uppercase text-[14px] tracking-wider border-b-2 border-primary pb-2 mb-4">Tambah akun baru</h3>
        <FormPengguna />
      </section>
    </div>
  )
}
