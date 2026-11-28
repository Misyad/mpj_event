import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import AdminPusatShell from './AdminPusatShell'
import { AUTH_ROLES } from '@/lib/auth/roles'
import { getCurrentAdminSession } from '@/lib/server/rbac'

export default async function AdminPusatLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentAdminSession(AUTH_ROLES.superAdmin)
  if (!session) redirect('/auth/super-admin-login?next=%2Fadmin-pusat')

  return <AdminPusatShell>{children}</AdminPusatShell>
}
