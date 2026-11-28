import 'server-only'

import { createHash, createHmac, randomUUID } from 'crypto'
import { hasPermission, type AdminPermission } from '@/lib/auth/permissions'
import { getCurrentAdminSession } from '@/lib/server/rbac'

export class ApiEventError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly payload: unknown = null,
  ) {
    super(message)
    this.name = 'ApiEventError'
  }
}

export const API_EVENT_BASE_URL = (
  process.env.MPJ_EVENT_API_BASE_URL ||
  process.env.MPJ_EVENT_API_URL ||
  process.env.NEXT_PUBLIC_MPJ_EVENT_API_BASE_URL ||
  'http://127.0.0.1:8098/api-event/v1'
).replace(/\/+$/, '')

export const API_EVENT_ADMIN_TOKEN = process.env.MPJ_EVENT_API_ADMIN_TOKEN || process.env.EVENT_API_TOKEN || ''

export function apiEventUrl(path: string) {
  return `${API_EVENT_BASE_URL}/${path.replace(/^\/+/, '')}`
}

function messageFromPayload(payload: unknown, fallback: string) {
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>
    if (typeof record.message === 'string') return record.message
    if (typeof record.error === 'string') return record.error
    if (record.errors && typeof record.errors === 'object') return 'Validasi Laravel api-event gagal'
  }

  return fallback
}

function parseApiEventPayload(text: string, status: number) {
  if (!text) return null

  try {
    return JSON.parse(text)
  } catch (error) {
    throw new ApiEventError(
      `Laravel api-event mengembalikan response non-JSON (${status})`,
      status,
      { raw: text, parseError: error instanceof Error ? error.message : 'Invalid JSON' },
    )
  }
}

async function materializeAdminBody(body: BodyInit | null | undefined, method: string, headers: Headers) {
  if (body === null || body === undefined) return { bytes: new Uint8Array(), body: undefined }
  if (typeof body === 'string') return { bytes: new TextEncoder().encode(body), body }
  if (body instanceof URLSearchParams) {
    const value = body.toString()
    if (!headers.has('content-type')) headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8')
    return { bytes: new TextEncoder().encode(value), body: value }
  }
  if (body instanceof FormData) {
    const encoded = new Request('http://localhost/', { method, body })
    const contentType = encoded.headers.get('content-type')
    if (contentType) headers.set('content-type', contentType)
    const bytes = new Uint8Array(await encoded.arrayBuffer())
    // Kirim byte yang sama dengan yang di-hash; membuat Request kedua dari
    // FormData akan menghasilkan multipart boundary yang berbeda.
    return { bytes, body: bytes }
  }
  if (body instanceof Blob) {
    if (body.type && !headers.has('content-type')) headers.set('content-type', body.type)
    const bytes = new Uint8Array(await body.arrayBuffer())
    return { bytes, body: bytes }
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const bytes = body instanceof ArrayBuffer
      ? new Uint8Array(body)
      : new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
    return { bytes, body: bytes }
  }
  throw new ApiEventError('Tipe body request admin tidak didukung untuk signing', 500)
}

export type ApiEventResponse<T> = {
  data: T
  status: number
}

export async function apiEventRequestWithResponse<T>(
  path: string,
  init: RequestInit & { admin?: AdminPermission } = {},
): Promise<ApiEventResponse<T>> {
  const headers = new Headers(init.headers)
  const method = String(init.method ?? 'GET').toUpperCase()
  const requestUrl = new URL(apiEventUrl(path))
  let requestBody = init.body

  if (!(requestBody instanceof FormData) && requestBody !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  if (init.admin) {
    if (!API_EVENT_ADMIN_TOKEN) throw new ApiEventError('Service token Laravel api-event belum dikonfigurasi', 500)
    headers.set('authorization', `Bearer ${API_EVENT_ADMIN_TOKEN}`)
    const session = await getCurrentAdminSession()
    if (!session || !['super-admin', 'regional-admin'].includes(session.role)) {
      throw new ApiEventError('Actor admin tidak terautentikasi', 401)
    }
    if (session.role === 'regional-admin' && !session.regionalId) {
      throw new ApiEventError('Admin Regional tidak memiliki regional_id', 403)
    }
    if (!hasPermission(session.permissions, init.admin)) {
      throw new ApiEventError('Actor admin tidak memiliki permission yang diminta', 403)
    }

    const secret = process.env.MPJ_EVENT_API_ACTOR_HMAC_SECRET
    if (!secret || secret.length < 32) {
      throw new ApiEventError('Actor HMAC secret wajib minimal 32 byte', 500)
    }
    const actor = Buffer.from(JSON.stringify({
      v: 2,
      sub: session.userId,
      role: session.role,
      region_id: session.role === 'regional-admin' ? session.regionalId : null,
      session_id: session.sessionId,
      permission: init.admin,
    })).toString('base64url')
    const timestamp = Math.floor(Date.now() / 1000).toString()
    const nonce = randomUUID()
    const materialized = await materializeAdminBody(requestBody, method, headers)
    requestBody = materialized.body
    const bodyHash = createHash('sha256').update(materialized.bytes).digest('hex')
    const canonicalQuery = requestUrl.search.slice(1)
    const canonical = [
      'v2', timestamp, nonce, method, requestUrl.pathname,
      canonicalQuery, bodyHash, actor,
    ].join('\n')
    const signature = createHmac('sha256', secret).update(canonical).digest('hex')
    headers.set('x-mpj-signature-version', '2')
    headers.set('x-mpj-actor', actor)
    headers.set('x-mpj-actor-timestamp', timestamp)
    headers.set('x-mpj-actor-nonce', nonce)
    headers.set('x-mpj-content-sha256', bodyHash)
    headers.set('x-mpj-actor-signature', signature)
  }

  const response = await fetch(requestUrl, {
    ...init,
    body: requestBody,
    headers,
    cache: init.cache ?? 'no-store',
  })
  const text = await response.text()
  const payload = parseApiEventPayload(text, response.status)

  if (!response.ok) {
    throw new ApiEventError(messageFromPayload(payload, `Laravel api-event error ${response.status}`), response.status, payload)
  }

  return { data: payload as T, status: response.status }
}

export async function apiEventRequest<T>(
  path: string,
  init: RequestInit & { admin?: AdminPermission } = {},
): Promise<T> {
  return (await apiEventRequestWithResponse<T>(path, init)).data
}

export function unwrapApiEventData<T>(payload: unknown): T {
  if (payload === null || payload === undefined) {
    throw new ApiEventError('Laravel api-event response kosong', 502, payload)
  }

  if (payload && typeof payload === 'object' && 'data' in payload) {
    const data = (payload as { data: unknown }).data
    if (data === null || data === undefined) {
      throw new ApiEventError('Laravel api-event response tidak memiliki data', 502, payload)
    }
    if (data && typeof data === 'object' && 'data' in data) {
      const nestedData = (data as { data: unknown }).data
      if (nestedData === null || nestedData === undefined) {
        throw new ApiEventError('Laravel api-event paginated response tidak memiliki data', 502, payload)
      }
      return nestedData as T
    }
    return data as T
  }

  return payload as T
}
