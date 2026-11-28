import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto'
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { NextRequest } from 'next/server'
import { cookies, headers } from 'next/headers'
import type { AuthRole } from '@/lib/auth/roles'
import { AUTH_ROLES, getAuthRoleConfig } from '@/lib/auth/roles'
import { ADMIN_PERMISSIONS, ADMIN_REGIONAL_DEFAULT_PERMISSIONS, type AdminPermission, hasPermission } from '@/lib/auth/permissions'
import { assertSameOriginMutation } from '@/lib/auth/same-origin'
import { assertSessionCsrf, assertSessionCsrfCookie } from '@/lib/auth/session-csrf'
import { createAccessToken, verifyAccessToken, type AccessTokenPayload } from '@/lib/auth/token'
import { withDb } from '@/lib/server/db'
import { ensureEventV4Schema } from '@/lib/server/events'

type UserRow = RowDataPacket & {
  id: string
  full_name: string
  email: string
  whatsapp: string | null
  institution_name: string | null
  niam: string | null
  password_hash: string
  status: 'active' | 'suspended' | 'inactive'
  email_verified_at: Date | string | null
  last_login_at: Date | string | null
}

type AdminRow = RowDataPacket & {
  id: string
  full_name: string
  email: string
  status: string
  last_login_at: Date | string | null
  regional_id: string | null
  regional_name: string | null
  permissions: string | null
  active_sessions: number
}

type RegionalRow = RowDataPacket & {
  id: string
  name: string
  code: string
  status: string
}

type PublicAccountRow = RowDataPacket & {
  id: string
  full_name: string
  email: string
  whatsapp: string | null
  niam: string | null
  status: string
  email_verified_at: Date | string | null
  last_login_at: Date | string | null
  created_at: Date | string
  roles: string | null
  total_events: number
}

export type AdminSession = AccessTokenPayload & {
  email?: string
  fullName?: string
}

export type PublicUserProfile = {
  id: string
  fullName: string
  email: string
  whatsapp: string | null
  institution: string | null
  niam: string | null
}

export type PublicAccountUser = {
  id: string
  fullName: string
  email: string
  whatsapp: string | null
  niam: string | null
  status: string
  roles: string[]
  emailVerifiedAt: string | null
  lastLoginAt: string | null
  createdAt: string | null
  totalEvents: number
}

export type PublicAccountSummary = {
  total: number
  active: number
  suspended: number
  inactive: number
  newestUser: PublicAccountUser | null
}

export type PublicAccountList = {
  summary: PublicAccountSummary
  items: PublicAccountUser[]
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

export function verifyPassword(password: string, storedHash: string) {
  const [algorithm, salt, hash] = storedHash.split(':')
  if (algorithm !== 'scrypt' || !salt || !hash) return false
  const candidate = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

async function ensureColumn(connection: PoolConnection, tableName: string, columnName: string, definition: string) {
  const [rows] = await connection.query<RowDataPacket[]>(
    `
      SELECT COUNT(*) AS total
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = :tableName
        AND COLUMN_NAME = :columnName
    `,
    { tableName, columnName },
  )

  if (Number(rows[0]?.total || 0) === 0) {
    await connection.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`)
  }
}

export async function ensureRbacSchema(connection: PoolConnection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS regionals (
      id VARCHAR(36) NOT NULL,
      name VARCHAR(255) NOT NULL,
      code VARCHAR(80) NOT NULL,
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY regionals_code_unique (code)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(36) NOT NULL,
      full_name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      email_verified_at DATETIME NULL,
      last_login_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY users_email_unique (email)
    )
  `)
  await ensureColumn(connection, 'users', 'whatsapp', 'VARCHAR(50) NULL')
  await ensureColumn(connection, 'users', 'institution_name', 'VARCHAR(255) NULL')
  await ensureColumn(connection, 'users', 'niam', 'VARCHAR(50) NULL')

  await connection.query(`
    CREATE TABLE IF NOT EXISTS roles (
      id VARCHAR(36) NOT NULL,
      code VARCHAR(80) NOT NULL,
      name VARCHAR(255) NOT NULL,
      description TEXT NULL,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY roles_code_unique (code)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS permissions (
      id VARCHAR(36) NOT NULL,
      code VARCHAR(120) NOT NULL,
      name VARCHAR(255) NOT NULL,
      module VARCHAR(80) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY permissions_code_unique (code)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id VARCHAR(36) NOT NULL,
      permission_id VARCHAR(36) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (role_id, permission_id)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS user_roles (
      user_id VARCHAR(36) NOT NULL,
      role_id VARCHAR(36) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, role_id)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS admin_regional_access (
      user_id VARCHAR(36) NOT NULL,
      regional_id VARCHAR(36) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, regional_id)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      role_code VARCHAR(80) NOT NULL,
      regional_id VARCHAR(36) NULL,
      refresh_token_hash VARCHAR(255) NOT NULL,
      user_agent VARCHAR(500) NULL,
      ip_address VARCHAR(80) NULL,
      revoked_at DATETIME NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME NULL,
      PRIMARY KEY (id),
      KEY admin_sessions_user_idx (user_id)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS admin_activity_logs (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NULL,
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(120) NULL,
      entity_id VARCHAR(36) NULL,
      metadata JSON NULL,
      ip_address VARCHAR(80) NULL,
      user_agent VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY admin_activity_logs_user_idx (user_id),
      KEY admin_activity_logs_action_idx (action)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS admin_login_history (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NULL,
      email VARCHAR(255) NOT NULL,
      role_code VARCHAR(80) NULL,
      success TINYINT(1) NOT NULL,
      failure_reason VARCHAR(255) NULL,
      ip_address VARCHAR(80) NULL,
      user_agent VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY admin_login_history_email_idx (email)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS admin_invitations (
      id VARCHAR(36) NOT NULL,
      email VARCHAR(255) NOT NULL,
      role_id VARCHAR(36) NOT NULL,
      regional_id VARCHAR(36) NULL,
      token_hash VARCHAR(255) NOT NULL,
      accepted_at DATETIME NULL,
      expires_at DATETIME NOT NULL,
      created_by VARCHAR(36) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY admin_invitations_email_idx (email)
    )
  `)

  await connection.query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      token_hash VARCHAR(255) NOT NULL,
      used_at DATETIME NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY password_reset_tokens_user_idx (user_id)
    )
  `)

  await ensureColumn(connection, 'mpj_event_events', 'region_id', 'VARCHAR(36) NULL')
  await ensureColumn(connection, 'mpj_event_events', 'scope', "VARCHAR(20) NOT NULL DEFAULT 'pusat'")
  await seedRbacDefaults(connection)
}

async function upsertRole(connection: PoolConnection, code: string, name: string, description: string) {
  const roleIds: Record<AuthRole, string> = {
    [AUTH_ROLES.superAdmin]: 'role-super-admin',
    [AUTH_ROLES.regionalAdmin]: 'role-regional-admin',
    [AUTH_ROLES.user]: 'role-user',
  }
  const id = roleIds[code as AuthRole] ?? `role-${code}`
  await connection.query(
    `
      INSERT INTO roles (id, code, name, description, is_system)
      VALUES (:id, :code, :name, :description, 1)
      ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)
    `,
    { id, code, name, description },
  )
  return id
}

async function seedRbacDefaults(connection: PoolConnection) {
  await connection.query(
    `
      INSERT INTO regionals (id, name, code)
      VALUES
        ('regional-jatim', 'Jawa Timur', 'jatim'),
        ('regional-jabar', 'Jawa Barat', 'jabar')
      ON DUPLICATE KEY UPDATE name = VALUES(name)
    `,
  )

  const superRoleId = await upsertRole(connection, AUTH_ROLES.superAdmin, 'Super Admin', 'Full access seluruh sistem')
  const regionalRoleId = await upsertRole(connection, AUTH_ROLES.regionalAdmin, 'Admin Regional', 'Admin dengan akses scoped regional')
  const userRoleId = await upsertRole(connection, AUTH_ROLES.user, 'User Publik', 'Akses peserta publik')

  for (const permission of ADMIN_PERMISSIONS) {
    const moduleName = permission === '*' ? 'system' : permission.split('.')[0]
    await connection.query(
      `
        INSERT INTO permissions (id, code, name, module)
        VALUES (:id, :code, :name, :moduleName)
        ON DUPLICATE KEY UPDATE name = VALUES(name), module = VALUES(module)
      `,
      {
        id: `permission-${permission.replace(/[^a-z0-9]/gi, '-')}`,
        code: permission,
        name: permission,
        moduleName,
      },
    )
  }

  // Runtime requests must never restore revoked grants or create predictable
  // demo accounts. A fresh environment may opt in once, explicitly.
  if (process.env.MPJ_BOOTSTRAP_RBAC === 'true') {
    await assignPermissions(connection, superRoleId, ['*'])
    await assignPermissions(connection, regionalRoleId, ADMIN_REGIONAL_DEFAULT_PERMISSIONS)
    await assignPermissions(connection, userRoleId, [])
  }

  if (process.env.NODE_ENV !== 'production' && process.env.MPJ_ENABLE_DEMO_SEED === 'true') {
    const demoSeedPassword = process.env.MPJ_DEMO_SEED_PASSWORD?.trim() ?? ''
    if (demoSeedPassword.length < 12) {
      throw new Error('MPJ_DEMO_SEED_PASSWORD minimal 12 karakter saat demo seed diaktifkan')
    }
    await upsertSeedUser(connection, {
      id: 'user-super-admin',
      fullName: 'Super Admin MPJ',
      email: 'superadmin@mpj.local',
      password: demoSeedPassword,
      roleId: superRoleId,
    })
    await upsertSeedUser(connection, {
      id: 'user-regional-jatim',
      fullName: 'Admin Regional Jawa Timur',
      email: 'regional.jatim@mpj.local',
      password: demoSeedPassword,
      roleId: regionalRoleId,
      regionalId: 'regional-jatim',
    })
    await upsertSeedUser(connection, {
      id: 'user-public-demo',
      fullName: 'User Peserta MPJ',
      email: 'user@mpj.local',
      password: demoSeedPassword,
      roleId: userRoleId,
    })
  }
}

async function assignPermissions(connection: PoolConnection, roleId: string, permissions: readonly string[]) {
  await connection.query('DELETE FROM role_permissions WHERE role_id = :roleId', { roleId })
  for (const permission of permissions) {
    const [rows] = await connection.query<RowDataPacket[]>('SELECT id FROM permissions WHERE code = :permission LIMIT 1', { permission })
    const permissionId = rows[0]?.id
    if (!permissionId) continue
    await connection.query(
      `
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        VALUES (:roleId, :permissionId)
      `,
      { roleId, permissionId },
    )
  }
}

async function upsertSeedUser(
  connection: PoolConnection,
  payload: { id: string; fullName: string; email: string; password: string; roleId: string; regionalId?: string },
) {
  await connection.query(
    `
      INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
      VALUES (:id, :fullName, :email, :passwordHash, 'active', NOW())
      ON DUPLICATE KEY UPDATE full_name = VALUES(full_name)
    `,
    {
      id: payload.id,
      fullName: payload.fullName,
      email: payload.email,
      passwordHash: hashPassword(payload.password),
    },
  )
  await connection.query('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (:userId, :roleId)', {
    userId: payload.id,
    roleId: payload.roleId,
  })
  if (payload.regionalId) {
    await connection.query('INSERT IGNORE INTO admin_regional_access (user_id, regional_id) VALUES (:userId, :regionalId)', {
      userId: payload.id,
      regionalId: payload.regionalId,
    })
  }
}

export async function ensureRbacSchemaWithDb(db: Pool) {
  const connection = await db.getConnection()
  try {
    await ensureRbacSchema(connection)
  } finally {
    connection.release()
  }
}

function mapPublicUserProfile(row: UserRow): PublicUserProfile {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    whatsapp: row.whatsapp ?? null,
    institution: row.institution_name ?? null,
    niam: row.niam ?? null,
  }
}

export async function getPublicUserProfile(userId: string): Promise<PublicUserProfile | null> {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [rows] = await connection.query<UserRow[]>('SELECT * FROM users WHERE id = :userId LIMIT 1', { userId })
      return rows[0] ? mapPublicUserProfile(rows[0]) : null
    } finally {
      connection.release()
    }
  })
}

export async function updatePublicUserProfile(
  session: AdminSession,
  payload: { fullName?: string; whatsapp?: string; institution?: string; institution_name?: string; niam?: string | null },
) {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const fullName = String(payload.fullName ?? '').trim()
      const whatsapp = String(payload.whatsapp ?? '').trim()
      const institution = String(payload.institution ?? payload.institution_name ?? '').trim()
      const niam = payload.niam === null ? '' : String(payload.niam ?? '').trim().toUpperCase()

      if (!fullName) throw new Error('Nama lengkap wajib diisi')
      if (!whatsapp) throw new Error('Nomor WhatsApp wajib diisi')
      if (!institution) throw new Error('Instansi wajib diisi')

      await connection.query<ResultSetHeader>(
        `
          UPDATE users
          SET full_name = :fullName,
              whatsapp = :whatsapp,
              institution_name = :institution,
              niam = :niam
          WHERE id = :userId
        `,
        {
          userId: session.userId,
          fullName,
          whatsapp,
          institution,
          niam: niam || null,
        },
      )

      const [rows] = await connection.query<UserRow[]>('SELECT * FROM users WHERE id = :userId LIMIT 1', {
        userId: session.userId,
      })
      if (!rows[0]) throw new Error('Profil user tidak ditemukan')
      return mapPublicUserProfile(rows[0])
    } finally {
      connection.release()
    }
  })
}

function requestMeta(request: NextRequest) {
  return {
    ipAddress: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null,
    userAgent: request.headers.get('user-agent') || null,
  }
}

async function auditLogin(connection: PoolConnection, payload: {
  userId?: string | null
  email: string
  roleCode?: string | null
  success: boolean
  failureReason?: string | null
  ipAddress?: string | null
  userAgent?: string | null
}) {
  await connection.query<ResultSetHeader>(
    `
      INSERT INTO admin_login_history (id, user_id, email, role_code, success, failure_reason, ip_address, user_agent)
      VALUES (:id, :userId, :email, :roleCode, :success, :failureReason, :ipAddress, :userAgent)
    `,
    {
      id: randomUUID(),
      userId: payload.userId ?? null,
      email: payload.email,
      roleCode: payload.roleCode ?? null,
      success: payload.success ? 1 : 0,
      failureReason: payload.failureReason ?? null,
      ipAddress: payload.ipAddress ?? null,
      userAgent: payload.userAgent ?? null,
    },
  )
}

function parseJsonColumn(value: unknown) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function normalizeRegionalCode(code: string) {
  return code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export async function writeActivityLog(
  connection: PoolConnection,
  payload: {
    userId?: string | null
    action: string
    entityType?: string | null
    entityId?: string | null
    metadata?: Record<string, unknown>
    request?: NextRequest
  },
) {
  const meta = payload.request ? requestMeta(payload.request) : { ipAddress: null, userAgent: null }
  await connection.query<ResultSetHeader>(
    `
      INSERT INTO admin_activity_logs (id, user_id, action, entity_type, entity_id, metadata, ip_address, user_agent)
      VALUES (:id, :userId, :action, :entityType, :entityId, :metadata, :ipAddress, :userAgent)
    `,
    {
      id: randomUUID(),
      userId: payload.userId ?? null,
      action: payload.action,
      entityType: payload.entityType ?? null,
      entityId: payload.entityId ?? null,
      metadata: JSON.stringify(payload.metadata ?? {}),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  )
}

async function getUserPermissions(connection: PoolConnection, userId: string, role?: AuthRole) {
  const [rows] = await connection.query<RowDataPacket[]>(
    `
      SELECT DISTINCT p.code
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = :userId
        AND (:role = '' OR r.code = :role)
      ORDER BY p.code ASC
    `,
    { userId, role: role ?? '' },
  )
  return rows.map((row) => String(row.code))
}

async function getUserRoles(connection: PoolConnection, userId: string) {
  const [rows] = await connection.query<RowDataPacket[]>(
    `
      SELECT r.code
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = :userId
      ORDER BY r.code ASC
    `,
    { userId },
  )

  const roleOrder: AuthRole[] = [AUTH_ROLES.superAdmin, AUTH_ROLES.regionalAdmin, AUTH_ROLES.user]
  const roles = rows
    .map((row) => String(row.code))
    .filter((role): role is AuthRole => roleOrder.includes(role as AuthRole))

  return roles.sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b))
}

async function getRegionalId(connection: PoolConnection, userId: string) {
  const [rows] = await connection.query<RowDataPacket[]>(
    'SELECT regional_id FROM admin_regional_access WHERE user_id = :userId LIMIT 1',
    { userId },
  )
  return (rows[0]?.regional_id as string | undefined) ?? null
}

export async function loginAdmin(request: NextRequest, payload: { role?: AuthRole; email: string; password: string; remember: boolean }) {
  assertSameOriginMutation(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    const meta = requestMeta(request)
    const requestedRole = payload.role ?? null
    const email = payload.email.trim().toLowerCase()
    try {
      await ensureRbacSchema(connection)
      const [userRows] = await connection.query<UserRow[]>('SELECT * FROM users WHERE email = :email LIMIT 1', { email })
      const user = userRows[0]

      if (!user) {
        if (process.env.NODE_ENV !== 'production') {
          console.log('[LOGIN DEBUG]', { email, role: requestedRole, userFound: false, passwordMatch: false })
        }
        await auditLogin(connection, { email, roleCode: requestedRole, success: false, failureReason: 'user_not_found', ...meta })
        throw new Error('Akun belum terdaftar')
      }

      if (user.status !== 'active') {
        await auditLogin(connection, { userId: user.id, email, roleCode: requestedRole, success: false, failureReason: 'user_suspended', ...meta })
        throw new Error('Akun admin tidak aktif')
      }

      const passwordMatch = verifyPassword(payload.password, user.password_hash)
      if (process.env.NODE_ENV !== 'production') {
        console.log('[LOGIN DEBUG]', { email, role: requestedRole, userFound: true, passwordMatch })
      }

      if (!passwordMatch) {
        await auditLogin(connection, { userId: user.id, email, roleCode: requestedRole, success: false, failureReason: 'invalid_password', ...meta })
        throw new Error('Password salah')
      }

      const roles = await getUserRoles(connection, user.id)
      if (roles.length === 0) {
        await auditLogin(connection, { userId: user.id, email, roleCode: requestedRole, success: false, failureReason: 'role_not_found', ...meta })
        throw new Error('Akun ini belum memiliki role akses')
      }

      if (!payload.role && roles.length > 1) {
        return {
          requiresRoleSelection: true as const,
          roles,
          user: {
            id: user.id,
            email: user.email,
            fullName: user.full_name,
          },
        }
      }

      const role = payload.role ?? roles[0]
      if (!roles.includes(role)) {
        await auditLogin(connection, { userId: user.id, email, roleCode: role, success: false, failureReason: 'role_mismatch', ...meta })
        throw new Error('Akun ini tidak memiliki akses role yang dipilih')
      }

      const permissions = await getUserPermissions(connection, user.id, role)
      const regionalId = await getRegionalId(connection, user.id)
      if (role === AUTH_ROLES.regionalAdmin && !regionalId) throw new Error('Admin Regional wajib memiliki regional_id')

      const sessionId = randomUUID()
      const refreshToken = randomBytes(32).toString('hex')
      const maxAge = payload.remember ? 60 * 60 * 24 * 30 : 60 * 60 * 8
      const expiresAt = new Date(Date.now() + maxAge * 1000)
      const accessToken = await createAccessToken({
        sessionId,
        userId: user.id,
        role,
        regionalId,
        permissions,
        email: user.email,
        fullName: user.full_name,
        exp: Math.floor(expiresAt.getTime() / 1000),
      })

      await connection.query<ResultSetHeader>(
        `
          INSERT INTO admin_sessions (id, user_id, role_code, regional_id, refresh_token_hash, user_agent, ip_address, expires_at, last_seen_at)
          VALUES (:id, :userId, :roleCode, :regionalId, :refreshTokenHash, :userAgent, :ipAddress, :expiresAt, NOW())
        `,
        {
          id: sessionId,
          userId: user.id,
          roleCode: role,
          regionalId,
          refreshTokenHash: hashPassword(refreshToken),
          userAgent: meta.userAgent,
          ipAddress: meta.ipAddress,
          expiresAt,
        },
      )
      await connection.query('UPDATE users SET last_login_at = NOW() WHERE id = :userId', { userId: user.id })
      await auditLogin(connection, { userId: user.id, email, roleCode: role, success: true, ...meta })
      await writeActivityLog(connection, {
        userId: user.id,
        action: 'admin.login',
        entityType: 'admin_session',
        entityId: sessionId,
        metadata: { role, regionalId },
        request,
      })

      return { user, role, regionalId, permissions, sessionId, accessToken, refreshToken: `${sessionId}.${refreshToken}`, maxAge }
    } finally {
      connection.release()
    }
  })
}

export async function refreshAdminSession(request: NextRequest) {
  assertSameOriginMutation(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)

      for (const role of [AUTH_ROLES.superAdmin, AUTH_ROLES.regionalAdmin, AUTH_ROLES.user]) {
        const config = getAuthRoleConfig(role)
        const refreshCookie = config ? request.cookies.get(`${config.cookieName}_refresh`)?.value : undefined
        if (!refreshCookie) continue

        const [sessionId, refreshSecret] = refreshCookie.split('.')
        if (!sessionId || !refreshSecret) continue

        const [sessions] = await connection.query<RowDataPacket[]>(
          `
            SELECT s.id, s.user_id, s.role_code, s.regional_id, s.refresh_token_hash, s.expires_at, u.status, u.email, u.full_name
            FROM admin_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.id = :sessionId
              AND s.role_code = :role
              AND s.revoked_at IS NULL
              AND s.expires_at > NOW()
            LIMIT 1
          `,
          { sessionId, role },
        )
        const session = sessions[0]
        if (!session || session.status !== 'active' || !verifyPassword(refreshSecret, String(session.refresh_token_hash))) continue

        assertSessionCsrf(request, {
          sessionId: String(session.id),
          userId: String(session.user_id),
          role,
        })
        const permissions = await getUserPermissions(connection, String(session.user_id), role)
        const maxAge = 60 * 60 * 8
        const expiresAt = Math.floor(Date.now() / 1000) + maxAge
        const accessToken = await createAccessToken({
          sessionId: String(session.id),
          userId: String(session.user_id),
          role,
          regionalId: session.regional_id ? String(session.regional_id) : null,
          permissions,
          email: String(session.email),
          fullName: String(session.full_name),
          exp: expiresAt,
        })

        await connection.query('UPDATE admin_sessions SET last_seen_at = NOW() WHERE id = :sessionId', { sessionId })
        return {
          sessionId: String(session.id),
          role,
          accessToken,
          maxAge,
          user: {
            id: String(session.user_id),
            email: String(session.email),
            fullName: String(session.full_name),
          },
        }
      }

      throw new Error('Refresh token tidak valid')
    } finally {
      connection.release()
    }
  })
}

export async function revokeCurrentSession(request: NextRequest) {
  assertSameOriginMutation(request)
  const accessSession = await getSessionFromRequest(request)

  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      let session = accessSession

      if (!session) {
        for (const role of [AUTH_ROLES.superAdmin, AUTH_ROLES.regionalAdmin, AUTH_ROLES.user]) {
          const config = getAuthRoleConfig(role)
          const refreshCookie = config ? request.cookies.get(`${config.cookieName}_refresh`)?.value : undefined
          if (!refreshCookie) continue

          const [sessionId, refreshSecret] = refreshCookie.split('.')
          if (!sessionId || !refreshSecret) continue

          const [sessions] = await connection.query<RowDataPacket[]>(
            `
              SELECT id, user_id, role_code, regional_id, refresh_token_hash
              FROM admin_sessions
              WHERE id = :sessionId
                AND role_code = :role
                AND revoked_at IS NULL
              LIMIT 1
            `,
            { sessionId, role },
          )
          const refreshSession = sessions[0]
          if (!refreshSession || !verifyPassword(refreshSecret, String(refreshSession.refresh_token_hash))) continue

          session = {
            sessionId: String(refreshSession.id),
            userId: String(refreshSession.user_id),
            role,
            regionalId: refreshSession.regional_id ? String(refreshSession.regional_id) : null,
            permissions: await getUserPermissions(connection, String(refreshSession.user_id)),
            exp: Math.floor(Date.now() / 1000),
          }
          break
        }
      }

      if (!session) return null

      assertSessionCsrf(request, session)
      await connection.query('UPDATE admin_sessions SET revoked_at = NOW() WHERE id = :sessionId AND revoked_at IS NULL', {
        sessionId: session.sessionId,
      })
      await writeActivityLog(connection, {
        userId: session.userId,
        action: 'admin.logout',
        entityType: 'admin_session',
        entityId: session.sessionId,
        request,
      })
      return session
    } finally {
      connection.release()
    }
  })
}

async function validateActiveSession(payload: AccessTokenPayload): Promise<AdminSession | null> {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `
          SELECT s.regional_id, u.email, u.full_name
          FROM admin_sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.id = :sessionId
            AND s.user_id = :userId
            AND s.role_code = :role
            AND s.revoked_at IS NULL
            AND s.expires_at > NOW()
            AND u.status = 'active'
          LIMIT 1
        `,
        { sessionId: payload.sessionId, userId: payload.userId, role: payload.role },
      )
      const row = rows[0]
      if (!row) return null

      const roles = await getUserRoles(connection, payload.userId)
      if (!roles.includes(payload.role)) return null

      const storedRegionalId = row.regional_id ? String(row.regional_id) : null
      const currentRegionalId = payload.role === AUTH_ROLES.regionalAdmin
        ? await getRegionalId(connection, payload.userId)
        : null
      if (payload.role === AUTH_ROLES.regionalAdmin) {
        if (!currentRegionalId || storedRegionalId !== currentRegionalId || payload.regionalId !== currentRegionalId) return null
      } else if (storedRegionalId !== null || payload.regionalId !== null) {
        return null
      }

      return {
        ...payload,
        regionalId: currentRegionalId,
        permissions: await getUserPermissions(connection, payload.userId, payload.role),
        email: String(row.email),
        fullName: String(row.full_name),
      }
    } finally {
      connection.release()
    }
  })
}

export async function getSessionFromRequest(request: NextRequest, role?: AuthRole): Promise<AdminSession | null> {
  const candidateRoles = role ? [role] : [AUTH_ROLES.superAdmin, AUTH_ROLES.regionalAdmin, AUTH_ROLES.user]
  for (const candidateRole of candidateRoles) {
    const config = getAuthRoleConfig(candidateRole)
    const token = config ? request.cookies.get(config.cookieName)?.value : undefined
    const payload = await verifyAccessToken(token)
    if (payload && payload.role === candidateRole) return validateActiveSession(payload)
  }
  return null
}

export async function getCurrentAdminSession(role?: AuthRole): Promise<AdminSession | null> {
  const cookieStore = await cookies()
  const candidateRoles = role ? [role] : [AUTH_ROLES.superAdmin, AUTH_ROLES.regionalAdmin, AUTH_ROLES.user]
  for (const candidateRole of candidateRoles) {
    const config = getAuthRoleConfig(candidateRole)
    const token = config ? cookieStore.get(config.cookieName)?.value : undefined
    const payload = await verifyAccessToken(token)
    if (payload && payload.role === candidateRole) return validateActiveSession(payload)
  }
  return null
}

export async function getOptionalPublicMutationSession(request: NextRequest) {
  const session = await getSessionFromRequest(request, AUTH_ROLES.user)
  assertSameOriginMutation(request)
  if (session) assertSessionCsrf(request, session)
  return session
}

export async function requirePublicUserMutation(request: NextRequest) {
  const session = await getSessionFromRequest(request, AUTH_ROLES.user)
  if (!session) throw new Error('Unauthorized')
  assertSameOriginMutation(request)
  assertSessionCsrf(request, session)
  return session
}

export async function requireAdminPermission(
  request: NextRequest,
  permission: AdminPermission,
  options: { regionalScopedApi?: boolean } = {},
) {
  const session = await getSessionFromRequest(request)
  if (!session) throw new Error('Unauthorized')
  assertSameOriginMutation(request)
  assertSessionCsrf(request, session)
  if (!hasPermission(session.permissions, permission)) throw new Error('Forbidden')
  if (session.role === AUTH_ROLES.regionalAdmin && options.regionalScopedApi !== true) {
    throw new Error('Regional route belum dimigrasikan ke scoped API')
  }
  return session
}

export async function requireSuperAdmin(request: NextRequest) {
  const session = await getSessionFromRequest(request, AUTH_ROLES.superAdmin)
  if (!session) throw new Error('Unauthorized')
  assertSameOriginMutation(request)
  assertSessionCsrf(request, session)
  return session
}

export async function requireCurrentAdminPermission(permission: AdminPermission) {
  const session = await getCurrentAdminSession()
  if (!session) throw new Error('Unauthorized')
  await requireSameOriginServerAction()
  const cookieStore = await cookies()
  assertSessionCsrfCookie(cookieStore, session)
  if (!hasPermission(session.permissions, permission)) throw new Error('Forbidden')
  return session
}

export async function getOptionalPublicServerActionSession() {
  const session = await getCurrentAdminSession(AUTH_ROLES.user)
  await requireSameOriginServerAction()
  if (session) {
    const cookieStore = await cookies()
    assertSessionCsrfCookie(cookieStore, session)
  }
  return session
}

export async function requireSameOriginServerAction() {
  const headerStore = await headers()
  assertSameOriginMutation({
    method: 'POST',
    headers: headerStore,
  })
}

export function requireRegionalScope(session: AdminSession, requestedRegionalId: string | null | undefined) {
  if (session.role === AUTH_ROLES.superAdmin) return requestedRegionalId ?? null
  if (!session.regionalId) throw new Error('Admin Regional tidak memiliki regional_id')
  if (requestedRegionalId && requestedRegionalId !== session.regionalId) throw new Error('Regional scope tidak valid')
  return session.regionalId
}

function toIsoString(value: Date | string | null | undefined) {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : String(value)
}

function mapPublicAccountUser(row: PublicAccountRow): PublicAccountUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    whatsapp: row.whatsapp,
    niam: row.niam,
    status: row.status,
    roles: row.roles ? row.roles.split(',').filter(Boolean) : [],
    emailVerifiedAt: toIsoString(row.email_verified_at),
    lastLoginAt: toIsoString(row.last_login_at),
    createdAt: toIsoString(row.created_at),
    totalEvents: Number(row.total_events || 0),
  }
}

export async function listPublicUserAccounts(filters: { search?: string; status?: string; limit?: number } = {}): Promise<PublicAccountList> {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      await ensureEventV4Schema(connection)

      const search = filters.search?.trim() ?? ''
      const status = filters.status && ['active', 'suspended', 'inactive'].includes(filters.status) ? filters.status : ''
      const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 250)
      const searchLike = `%${search}%`

      const baseWhere = `
        EXISTS (
          SELECT 1
          FROM user_roles role_filter_ur
          JOIN roles role_filter_r ON role_filter_r.id = role_filter_ur.role_id
          WHERE role_filter_ur.user_id = u.id
            AND role_filter_r.code = :roleCode
        )
        AND (:status = '' OR u.status = :status)
        AND (
          :search = ''
          OR u.full_name LIKE :searchLike
          OR u.email LIKE :searchLike
          OR COALESCE(u.whatsapp, '') LIKE :searchLike
          OR COALESCE(u.niam, '') LIKE :searchLike
        )
      `

      const [rows] = await connection.query<PublicAccountRow[]>(
        `
          SELECT
            u.id,
            u.full_name,
            u.email,
            u.whatsapp,
            u.niam,
            u.status,
            u.email_verified_at,
            u.last_login_at,
            u.created_at,
            GROUP_CONCAT(DISTINCT r.code ORDER BY r.code SEPARATOR ',') AS roles,
            COUNT(DISTINCT p.id) AS total_events
          FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          JOIN roles r ON r.id = ur.role_id
          LEFT JOIN mpj_event_participants p ON p.user_id = u.id
          WHERE ${baseWhere}
          GROUP BY u.id, u.full_name, u.email, u.whatsapp, u.niam, u.status, u.email_verified_at, u.last_login_at, u.created_at
          ORDER BY u.created_at DESC
          LIMIT :limit
        `,
        { roleCode: AUTH_ROLES.user, status, search, searchLike, limit },
      )

      const [summaryRows] = await connection.query<RowDataPacket[]>(
        `
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN u.status = 'active' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN u.status = 'suspended' THEN 1 ELSE 0 END) AS suspended,
            SUM(CASE WHEN u.status = 'inactive' THEN 1 ELSE 0 END) AS inactive
          FROM users u
          WHERE ${baseWhere}
        `,
        { roleCode: AUTH_ROLES.user, status, search, searchLike },
      )

      const items = rows.map(mapPublicAccountUser)
      const summaryRow = summaryRows[0] ?? {}

      return {
        summary: {
          total: Number(summaryRow.total || 0),
          active: Number(summaryRow.active || 0),
          suspended: Number(summaryRow.suspended || 0),
          inactive: Number(summaryRow.inactive || 0),
          newestUser: items[0] ?? null,
        },
        items,
      }
    } finally {
      connection.release()
    }
  })
}

export async function listRegionalAdmins() {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [rows] = await connection.query<AdminRow[]>(
        `
          SELECT
            u.id,
            u.full_name,
            u.email,
            u.status,
            u.last_login_at,
            ara.regional_id,
            rg.name AS regional_name,
            COUNT(DISTINCT s.id) AS active_sessions,
            GROUP_CONCAT(DISTINCT p.code ORDER BY p.code SEPARATOR ',') AS permissions
          FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          JOIN roles r ON r.id = ur.role_id
          LEFT JOIN admin_regional_access ara ON ara.user_id = u.id
          LEFT JOIN regionals rg ON rg.id = ara.regional_id
          LEFT JOIN admin_sessions s ON s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()
          LEFT JOIN role_permissions rp ON rp.role_id = r.id
          LEFT JOIN permissions p ON p.id = rp.permission_id
          WHERE r.code = :roleCode
          GROUP BY u.id, u.full_name, u.email, u.status, u.last_login_at, ara.regional_id, rg.name
          ORDER BY u.created_at DESC
        `,
        { roleCode: AUTH_ROLES.regionalAdmin },
      )
      return rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        status: row.status,
        lastLoginAt: row.last_login_at instanceof Date ? row.last_login_at.toISOString() : row.last_login_at,
        regionalId: row.regional_id,
        regionalName: row.regional_name,
        activeSessions: Number(row.active_sessions || 0),
        permissions: row.permissions ? row.permissions.split(',') : [],
        totalPeserta: 0,
      }))
    } finally {
      connection.release()
    }
  })
}

export async function listRolesWithPermissions() {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [roles] = await connection.query<RowDataPacket[]>(
        `
          SELECT r.id, r.code, r.name, r.description, GROUP_CONCAT(p.code ORDER BY p.code SEPARATOR ',') AS permissions
          FROM roles r
          LEFT JOIN role_permissions rp ON rp.role_id = r.id
          LEFT JOIN permissions p ON p.id = rp.permission_id
          WHERE r.code IN (:superAdmin, :regionalAdmin, :userRole)
          GROUP BY r.id, r.code, r.name, r.description
          ORDER BY r.code ASC
        `,
        { superAdmin: AUTH_ROLES.superAdmin, regionalAdmin: AUTH_ROLES.regionalAdmin, userRole: AUTH_ROLES.user },
      )
      return roles.map((role) => ({
        id: role.id as string,
        code: role.code as string,
        name: role.name as string,
        description: role.description as string,
        permissions: role.permissions ? String(role.permissions).split(',') : [],
      }))
    } finally {
      connection.release()
    }
  })
}

export async function listRegionals(options: { activeOnly?: boolean } = {}) {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [rows] = await connection.query<RegionalRow[]>(
        `
          SELECT id, name, code, status
          FROM regionals
          WHERE (:activeOnly = 0 OR status = 'active')
          ORDER BY name ASC
        `,
        { activeOnly: options.activeOnly ? 1 : 0 },
      )
      return rows.map((row) => ({
        id: row.id as string,
        name: row.name as string,
        code: row.code as string,
        status: row.status as string,
      }))
    } finally {
      connection.release()
    }
  })
}

export async function createRegional(request: NextRequest, payload: { name: string; code: string }) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const name = payload.name.trim()
      const code = normalizeRegionalCode(payload.code)
      if (!name || !code) throw new Error('Nama dan kode regional wajib diisi')

      const id = randomUUID()
      await connection.query<ResultSetHeader>(
        `
          INSERT INTO regionals (id, name, code, status)
          VALUES (:id, :name, :code, 'active')
        `,
        { id, name, code },
      )
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'regional.created',
        entityType: 'regional',
        entityId: id,
        metadata: { name, code },
        request,
      })
      return { id, name, code, status: 'active' }
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message.includes('Duplicate')) throw new Error('Kode regional sudah digunakan')
      throw error
    } finally {
      connection.release()
    }
  })
}

export async function updateRegional(
  request: NextRequest,
  regionalId: string,
  payload: { name?: string; code?: string; status?: string },
) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [existingRows] = await connection.query<RegionalRow[]>('SELECT id, name, code, status FROM regionals WHERE id = :regionalId LIMIT 1', {
        regionalId,
      })
      if (!existingRows[0]) throw new Error('Regional tidak ditemukan')

      const name = payload.name !== undefined ? payload.name.trim() : existingRows[0].name
      const code = payload.code !== undefined ? normalizeRegionalCode(payload.code) : existingRows[0].code
      const status = payload.status !== undefined ? payload.status.trim() : existingRows[0].status
      if (!name || !code) throw new Error('Nama dan kode regional wajib diisi')
      if (!['active', 'inactive'].includes(status)) throw new Error('Status regional tidak valid')

      await connection.query(
        `
          UPDATE regionals
          SET name = :name, code = :code, status = :status
          WHERE id = :regionalId
        `,
        { regionalId, name, code, status },
      )
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'regional.updated',
        entityType: 'regional',
        entityId: regionalId,
        metadata: { name, code, status },
        request,
      })
      return { id: regionalId, name, code, status }
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message.includes('Duplicate')) throw new Error('Kode regional sudah digunakan')
      throw error
    } finally {
      connection.release()
    }
  })
}

export async function createRegionalAdmin(
  request: NextRequest,
  payload: { fullName: string; email: string; password?: string; regionalId: string },
) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const fullName = payload.fullName.trim()
      const email = payload.email.trim().toLowerCase()
      const password = payload.password?.trim() ?? ''
      if (!fullName || !email || !payload.regionalId) throw new Error('Nama, email, dan regional wajib diisi')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Format email tidak valid')
      if (password.length < 12) throw new Error('Password minimal 12 karakter')

      const [regionalRows] = await connection.query<RowDataPacket[]>(
        "SELECT id FROM regionals WHERE id = :regionalId AND status = 'active' LIMIT 1",
        { regionalId: payload.regionalId },
      )
      if (!regionalRows[0]) throw new Error('Regional aktif tidak ditemukan')

      const [roleRows] = await connection.query<RowDataPacket[]>('SELECT id FROM roles WHERE code = :code LIMIT 1', { code: AUTH_ROLES.regionalAdmin })
      const roleId = roleRows[0]?.id as string | undefined
      if (!roleId) throw new Error('Role Admin Regional belum tersedia')

      const userId = randomUUID()
      await connection.query<ResultSetHeader>(
        `
          INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
          VALUES (:userId, :fullName, :email, :passwordHash, 'active', NULL)
        `,
        {
          userId,
          fullName,
          email,
          passwordHash: hashPassword(password),
        },
      )
      await connection.query('INSERT INTO user_roles (user_id, role_id) VALUES (:userId, :roleId)', { userId, roleId })
      await connection.query('INSERT INTO admin_regional_access (user_id, regional_id) VALUES (:userId, :regionalId)', {
        userId,
        regionalId: payload.regionalId,
      })
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'admin_regional.created',
        entityType: 'user',
        entityId: userId,
        metadata: { email, regionalId: payload.regionalId },
        request,
      })
      return { id: userId }
    } finally {
      connection.release()
    }
  })
}

export async function updateRegionalAdmin(request: NextRequest, userId: string, payload: { fullName?: string; regionalId?: string; status?: string }) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const fullName = payload.fullName?.trim()
      const regionalId = payload.regionalId?.trim()
      const status = payload.status?.trim()
      const allowedStatuses = new Set(['active', 'suspended', 'inactive'])

      const [adminRows] = await connection.query<RowDataPacket[]>(
        `
          SELECT u.id
          FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          JOIN roles r ON r.id = ur.role_id
          WHERE u.id = :userId AND r.code = :roleCode
          LIMIT 1
        `,
        { userId, roleCode: AUTH_ROLES.regionalAdmin },
      )
      if (!adminRows[0]) throw new Error('Admin regional tidak ditemukan')

      if (fullName) {
        await connection.query('UPDATE users SET full_name = :fullName WHERE id = :userId', { fullName, userId })
      }
      if (status) {
        if (!allowedStatuses.has(status)) throw new Error('Status admin tidak valid')
        await connection.query('UPDATE users SET status = :status WHERE id = :userId', { status, userId })
      }
      if (regionalId) {
        const [regionalRows] = await connection.query<RowDataPacket[]>(
          "SELECT id FROM regionals WHERE id = :regionalId AND status = 'active' LIMIT 1",
          { regionalId },
        )
        if (!regionalRows[0]) throw new Error('Regional aktif tidak ditemukan')
        await connection.query(
          `
            INSERT INTO admin_regional_access (user_id, regional_id)
            VALUES (:userId, :regionalId)
            ON DUPLICATE KEY UPDATE regional_id = VALUES(regional_id)
          `,
          {
            userId,
            regionalId,
          },
        )
        await connection.query('DELETE FROM admin_regional_access WHERE user_id = :userId AND regional_id <> :regionalId', {
          userId,
          regionalId,
        })
      }
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'admin_regional.updated',
        entityType: 'user',
        entityId: userId,
        metadata: payload,
        request,
      })

      const [updatedRows] = await connection.query<AdminRow[]>(
        `
          SELECT
            u.id,
            u.full_name,
            u.email,
            u.status,
            u.last_login_at,
            ara.regional_id,
            rg.name AS regional_name,
            COUNT(DISTINCT s.id) AS active_sessions,
            GROUP_CONCAT(DISTINCT p.code ORDER BY p.code SEPARATOR ',') AS permissions
          FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          JOIN roles r ON r.id = ur.role_id
          LEFT JOIN admin_regional_access ara ON ara.user_id = u.id
          LEFT JOIN regionals rg ON rg.id = ara.regional_id
          LEFT JOIN admin_sessions s ON s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()
          LEFT JOIN role_permissions rp ON rp.role_id = r.id
          LEFT JOIN permissions p ON p.id = rp.permission_id
          WHERE u.id = :userId AND r.code = :roleCode
          GROUP BY u.id, u.full_name, u.email, u.status, u.last_login_at, ara.regional_id, rg.name
          LIMIT 1
        `,
        { userId, roleCode: AUTH_ROLES.regionalAdmin },
      )
      const updated = updatedRows[0]
      return {
        id: updated.id,
        fullName: updated.full_name,
        email: updated.email,
        status: updated.status,
        lastLoginAt: updated.last_login_at instanceof Date ? updated.last_login_at.toISOString() : updated.last_login_at,
        regionalId: updated.regional_id,
        regionalName: updated.regional_name,
        activeSessions: Number(updated.active_sessions || 0),
        permissions: updated.permissions ? updated.permissions.split(',') : [],
        totalPeserta: 0,
      }
    } finally {
      connection.release()
    }
  })
}

export async function resetRegionalAdminPassword(request: NextRequest, userId: string) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const resetToken = randomBytes(24).toString('hex')
      await connection.query<ResultSetHeader>(
        `
          INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
          VALUES (:id, :userId, :tokenHash, DATE_ADD(NOW(), INTERVAL 1 DAY))
        `,
        { id: randomUUID(), userId, tokenHash: hashPassword(resetToken) },
      )
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'admin_regional.password_reset_requested',
        entityType: 'user',
        entityId: userId,
        request,
      })
      return { resetToken }
    } finally {
      connection.release()
    }
  })
}

export async function forceLogoutAdmin(request: NextRequest, userId: string) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      await connection.query('UPDATE admin_sessions SET revoked_at = NOW() WHERE user_id = :userId AND revoked_at IS NULL', { userId })
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'admin_regional.force_logout',
        entityType: 'user',
        entityId: userId,
        request,
      })
      return { id: userId }
    } finally {
      connection.release()
    }
  })
}

export async function getAdminActivity(userId: string) {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [rows] = await connection.query<RowDataPacket[]>(
        `
          SELECT action, entity_type, entity_id, metadata, created_at
          FROM admin_activity_logs
          WHERE user_id = :userId
          ORDER BY created_at DESC
          LIMIT 50
        `,
        { userId },
      )
      return rows.map((row) => ({
        action: row.action as string,
        entityType: row.entity_type as string | null,
        entityId: row.entity_id as string | null,
        metadata: parseJsonColumn(row.metadata),
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
      }))
    } finally {
      connection.release()
    }
  })
}

export type EntityActivityLog = {
  action: string
  entityType: string | null
  entityId: string | null
  metadata: unknown
  actorName: string | null
  actorEmail: string | null
  createdAt: string
}

export async function recordAdminActivity(
  actor: AdminSession,
  request: NextRequest,
  payload: {
    action: string
    entityType?: string | null
    entityId?: string | null
    metadata?: Record<string, unknown>
  },
) {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: payload.action,
        entityType: payload.entityType,
        entityId: payload.entityId,
        metadata: payload.metadata,
        request,
      })
    } finally {
      connection.release()
    }
  })
}

export async function getEntityActivityLogs(entityType: string, entityId: string, actions: string[] = []) {
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [rows] = await connection.query<RowDataPacket[]>(
        `
          SELECT
            aal.action,
            aal.entity_type,
            aal.entity_id,
            aal.metadata,
            aal.created_at,
            u.full_name AS actor_name,
            u.email AS actor_email
          FROM admin_activity_logs aal
          LEFT JOIN users u ON u.id = aal.user_id
          WHERE aal.entity_type = :entityType
            AND aal.entity_id = :entityId
            AND (:actionCount = 0 OR aal.action IN (:actions))
          ORDER BY aal.created_at DESC
          LIMIT 50
        `,
        { entityType, entityId, actionCount: actions.length, actions },
      )
      return rows.map((row) => ({
        action: row.action as string,
        entityType: row.entity_type as string | null,
        entityId: row.entity_id as string | null,
        metadata: parseJsonColumn(row.metadata),
        actorName: row.actor_name as string | null,
        actorEmail: row.actor_email as string | null,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      })) satisfies EntityActivityLog[]
    } finally {
      connection.release()
    }
  })
}

export async function updateRolePermissions(request: NextRequest, roleId: string, permissions: string[]) {
  const actor = await requireSuperAdmin(request)
  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const [roles] = await connection.query<RowDataPacket[]>('SELECT code FROM roles WHERE id = :roleId LIMIT 1', { roleId })
      if (!roles[0]) throw new Error('Role tidak ditemukan')
      const roleCode = roles[0].code as string
      const uniquePermissions = Array.from(new Set(permissions.map((permission) => String(permission).trim()).filter(Boolean)))
      const allowedPermissions = new Set<string>(ADMIN_PERMISSIONS)
      const invalidPermissions = uniquePermissions.filter((permission) => !allowedPermissions.has(permission))
      if (invalidPermissions.length > 0) {
        throw new Error(`Permission tidak valid: ${invalidPermissions.join(', ')}`)
      }
      if (roleCode !== AUTH_ROLES.superAdmin && uniquePermissions.includes('*')) {
        throw new Error('Permission * hanya untuk Super Admin')
      }
      if (roleCode === AUTH_ROLES.superAdmin && !uniquePermissions.includes('*')) {
        throw new Error('Super Admin harus memiliki permission *')
      }
      await assignPermissions(connection, roleId, uniquePermissions)
      await writeActivityLog(connection, {
        userId: actor.userId,
        action: 'role.permissions_updated',
        entityType: 'role',
        entityId: roleId,
        metadata: { permissions: uniquePermissions },
        request,
      })
      return { id: roleId, permissions: uniquePermissions }
    } finally {
      connection.release()
    }
  })
}

/**
 * SECURITY: Create public user account with hardcoded 'user' role
 * Role MUST NEVER be taken from request body to prevent role escalation
 * This function is ONLY for public self-registration
 */
export async function createPublicUserAccount(
  request: NextRequest,
  payload: { fullName: string; email: string; password: string; whatsapp?: string },
) {
  // Validate input - reject if role is provided in attempt to exploit
  const rawBody = await request.text()
  if (rawBody.includes('"role"') || rawBody.includes("'role'")) {
    console.warn(`[SECURITY] Role injection attempt detected in registration payload from ${requestMeta(request).ipAddress}`)
    throw new Error('Payload format tidak valid')
  }

  return withDb(async (db) => {
    const connection = await db.getConnection()
    try {
      await ensureRbacSchema(connection)
      const fullName = payload.fullName.trim()
      const email = payload.email.trim().toLowerCase()
      const password = payload.password.trim()
      const whatsapp = payload.whatsapp?.trim() || null

      // Validation
      if (!fullName || fullName.length < 3) throw new Error('Nama lengkap minimal 3 karakter')
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Format email tidak valid')
      if (!password || password.length < 8) throw new Error('Password minimal 8 karakter')
      if (whatsapp && !/^[0-9+\-\s()]{10,}$/.test(whatsapp)) throw new Error('Format WhatsApp tidak valid')

      // Check if email already exists
      const [existingUsers] = await connection.query<RowDataPacket[]>('SELECT id FROM users WHERE email = :email LIMIT 1', { email })
      if (existingUsers.length > 0) throw new Error('Email sudah terdaftar')

      // HARDCODED: Always assign 'user' role for public registration - NEVER take from request
      const [roleRows] = await connection.query<RowDataPacket[]>('SELECT id FROM roles WHERE code = :code LIMIT 1', { code: AUTH_ROLES.user })
      const userRoleId = roleRows[0]?.id as string | undefined
      if (!userRoleId) throw new Error('Role publik belum tersedia')

      const userId = randomUUID()
      const passwordHash = hashPassword(password)

      await connection.query<ResultSetHeader>(
        `
          INSERT INTO users (id, full_name, email, password_hash, whatsapp, status, email_verified_at)
          VALUES (:userId, :fullName, :email, :passwordHash, :whatsapp, 'active', NOW())
        `,
        { userId, fullName, email, passwordHash, whatsapp },
      )

      // SECURITY: Insert with hardcoded user role - NOT from request
      await connection.query('INSERT INTO user_roles (user_id, role_id) VALUES (:userId, :roleId)', {
        userId,
        roleId: userRoleId,
      })

      // Log registration
      await writeActivityLog(connection, {
        userId,
        action: 'user.registered',
        entityType: 'user',
        entityId: userId,
        metadata: { email, registrationPath: 'public_registration' },
        request,
      })

      console.log(`[REGISTRATION] ROLE ASSIGNED: public | Email: ${email} | UserID: ${userId} | Role: ${AUTH_ROLES.user}`)

      return {
        id: userId,
        fullName,
        email,
        role: AUTH_ROLES.user,
      }
    } finally {
      connection.release()
    }
  })
}

/**
 * Generate OTP for email verification during registration
 * OTP is stored in-memory with expiration (production should use Redis)
 */
const otpStore = new Map<string, { code: string; expiresAt: number; attempts: number }>()

function generateOtpCode(): string {
  return Math.random().toString().slice(2, 8).padStart(6, '0')
}

function storeOtp(email: string, code: string, validityMinutes = 10) {
  // Clean expired entries
  for (const [key, value] of otpStore.entries()) {
    if (value.expiresAt < Date.now()) {
      otpStore.delete(key)
    }
  }

  const expiresAt = Date.now() + validityMinutes * 60 * 1000
  otpStore.set(email, { code, expiresAt, attempts: 0 })
  return { expiresAt, code }
}

function verifyOtpCode(email: string, code: string): boolean {
  const otpData = otpStore.get(email)
  if (!otpData) return false
  if (otpData.expiresAt < Date.now()) {
    otpStore.delete(email)
    return false
  }
  if (otpData.code !== code) {
    otpData.attempts++
    if (otpData.attempts >= 5) {
      otpStore.delete(email)
      throw new Error('Terlalu banyak percobaan. Silakan minta OTP baru')
    }
    return false
  }
  return true
}

function removeOtp(email: string) {
  otpStore.delete(email)
}
