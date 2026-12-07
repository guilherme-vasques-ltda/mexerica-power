import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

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
