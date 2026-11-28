export const ADMIN_PERMISSIONS = [
  '*',
  'participants.read',
  'participants.create',
  'participants.update',
  'participants.verify',
  'events.read',
  'events.create',
  'events.update',
  'events.delete',
  'finance.read',
  'finance.manage',
  'master-data.read',
  'master-data.write',
  'regional.manage',
  'analytics.read',
  'competition.verify',
  'competition.score',
  'payment-gateway.read',
  'payment-gateway.manage',
  'settings.read',
  'settings.manage',
] as const

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]

export const ADMIN_REGIONAL_DEFAULT_PERMISSIONS: AdminPermission[] = [
  'participants.read',
  'participants.create',
  'participants.update',
  'participants.verify',
  'events.read',
  'events.create',
  'events.update',
  'events.delete',
  'finance.read',
  'finance.manage',
  'master-data.read',
  'master-data.write',
  'analytics.read',
  'competition.verify',
  'competition.score',
]

export const PERMISSION_LABELS: Record<AdminPermission, string> = {
  '*': 'Super access',
  'participants.read': 'Lihat peserta',
  'participants.create': 'Tambah peserta',
  'participants.update': 'Ubah peserta',
  'participants.verify': 'Verifikasi peserta',
  'events.read': 'Lihat event',
  'events.create': 'Buat event',
  'events.update': 'Ubah event',
  'events.delete': 'Hapus event',
  'finance.read': 'Lihat keuangan event',
  'finance.manage': 'Kelola keuangan event',
  'master-data.read': 'Lihat master data',
  'master-data.write': 'Kelola master data',
  'regional.manage': 'Kelola regional',
  'analytics.read': 'Lihat analytics',
  'competition.verify': 'Verifikasi lomba',
  'competition.score': 'Input nilai lomba',
  'payment-gateway.read': 'Lihat credential payment gateway',
  'payment-gateway.manage': 'Kelola credential payment gateway',
  'settings.read': 'Lihat pengaturan pusat',
  'settings.manage': 'Kelola pengaturan pusat',
}

export function hasPermission(permissions: string[], permission: AdminPermission) {
  return permissions.includes('*') || permissions.includes(permission)
}
