// The management area's own access record: every request, allowed or refused, by operator, action
// and outcome. Written before any data leaves, so a read that cannot be recorded is not served.
// Never holds a search term, an e-mail, a body or an address.

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { GestaoRole } from './contract'
import type { ClientSession, ObjectId } from 'mongodb'

export type GestaoAuditTarget = {
  kind: 'account' | 'team' | 'operator' | 'machine' | 'report' | 'publication_review' | 'ticket'
  id: string
}

export type GestaoAuditEntry = {
  _id?: ObjectId
  at: Date
  /** The request's id, also sent back as X-Request-Id. */
  correlationId: string
  operatorId: string | null
  role: GestaoRole | null
  /** The operation, from the closed list the entry serves, e.g. `me.read`. */
  action: string
  target?: GestaoAuditTarget
  /** Set when the target's account or team was erased and the link to it removed. */
  targetErased?: true
  /** For a search: an HMAC of the term, so the same term can be followed but never read. */
  termHmac?: string
  outcome: 'allowed' | 'refused' | 'failed'
  /** A category only, e.g. `no-grant` or `rate-limited`. */
  reason?: string
}

/** Thirteen months, like the admin access record, so a full year can be looked back on. */
export const GESTAO_AUDIT_RETENTION_DAYS = 395
export const gestaoAudit = () => db().collection<GestaoAuditEntry>('mexerica_gestao_audit')

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    gestaoAudit().createIndex(
      { at: 1 },
      { expireAfterSeconds: GESTAO_AUDIT_RETENTION_DAYS * 86_400 },
    ),
    gestaoAudit().createIndex({ 'target.kind': 1, 'target.id': 1 }, { sparse: true }),
    // The trail's filters, newest first.
    gestaoAudit().createIndex({ operatorId: 1, _id: -1 }),
    gestaoAudit().createIndex({ action: 1, _id: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/** Resolves only once a majority of the database holds the entry, or with the given transaction. */
export async function recordGestaoEntry(
  entry: Omit<GestaoAuditEntry, '_id'>,
  session?: ClientSession,
) {
  await ensureIndexes()
  await gestaoAudit().insertOne(
    { ...entry },
    session ? { session } : { writeConcern: { w: 'majority', wtimeoutMS: 5_000 } },
  )
}

/** The person finished, with their own code, a change an operator had asked for. */
export const recordCompletion = (
  action: 'people.email-changed' | 'people.password-changed',
  id: string,
  session: ClientSession,
) =>
  recordGestaoEntry(
    {
      at: new Date(),
      correlationId: crypto.randomUUID(),
      operatorId: null,
      role: null,
      action,
      target: { kind: 'account', id },
      outcome: 'allowed',
    },
    session,
  )

/** Whether the entry was written: what it is about must not go on without it. */
export const wasRecorded = (writing: Promise<unknown>): Promise<boolean> =>
  writing.then(
    () => true,
    (error: unknown) => {
      logError('gestao.audit.unavailable', error)

      return false
    },
  )

/** The person or team is gone: the record keeps the access, not who it was about. */
export const forgetGestaoTarget = (
  kind: GestaoAuditTarget['kind'],
  id: string,
  session?: ClientSession,
) =>
  gestaoAudit().updateMany(
    { 'target.kind': kind, 'target.id': id },
    { $unset: { target: '' }, $set: { targetErased: true } },
    { session },
  )
