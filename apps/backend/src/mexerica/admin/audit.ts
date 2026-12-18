import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { MiddlewareHandler } from 'hono'

export type AdminAuditEntry = {
  _id?: ObjectId
  adminUserId: string
  method: string
  /** The path without its query, so a search typed in the panel is never kept. */
  path: string
  status: number
  at: Date
}

export type AdminAuditView = Omit<AdminAuditEntry, '_id' | 'at'> & { id: string; at: string }

/** Thirteen months, so a full year can be looked back on. */
export const ADMIN_AUDIT_RETENTION_DAYS = 395
export const adminAudit = () => db().collection<AdminAuditEntry>('mexerica_admin_audit')

let indexes: Promise<unknown> | undefined

function ensureAuditIndexes(): Promise<unknown> {
  indexes ??= adminAudit()
    .createIndex({ at: 1 }, { expireAfterSeconds: ADMIN_AUDIT_RETENTION_DAYS * 86_400 })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export async function recordAdminEntry(entry: Omit<AdminAuditEntry, '_id'>) {
  await ensureAuditIndexes()
  await adminAudit().insertOne({ ...entry })
}

/** The newest entries first; `before` is the id of the last entry of the previous page. */
export async function listAdminAudit(limit: number, before?: string): Promise<AdminAuditView[]> {
  const filter = before && ObjectId.isValid(before) ? { _id: { $lt: new ObjectId(before) } } : {}
  const rows = await adminAudit().find(filter).sort({ _id: -1 }).limit(limit).toArray()

  return rows.map(({ _id, at, ...entry }) => ({
    ...entry,
    id: _id.toHexString(),
    at: at.toISOString(),
  }))
}

const MAX_PATH = 300
/** The check the panel makes before it shows itself; it reads no data. */
const UNRECORDED = /^(?:\/admin)?\/session$/

/**
 * Keeps who opened which admin route and when, after the admin check let them in. Only the
 * method, the path and the answer's status are kept: never the query, the body or the answer.
 */
export const recordAdminAccess: MiddlewareHandler<{ Variables: { adminUserId?: string } }> = async (
  c,
  next,
) => {
  await next()
  const adminUserId = c.get('adminUserId')
  const { method, path } = c.req

  if (!adminUserId || method === 'OPTIONS' || method === 'HEAD' || UNRECORDED.test(path)) return
  try {
    await recordAdminEntry({
      adminUserId,
      method,
      path: path.slice(0, MAX_PATH),
      status: c.res.status,
      at: new Date(),
    })
  } catch (error) {
    logError('mexerica.admin_audit.write_failed', error)
  }
}
