// Reading the management area's own access record, newest first and a page at a time, filtered by
// operator, action, outcome, target and period. Reading it is itself recorded by the entry.
import { ObjectId } from 'mongodb'

import { gestaoAudit } from './audit'

import type { GestaoAuditEntry, GestaoAuditTarget } from './audit'

export type GestaoAuditFilter = {
  operatorId?: string
  action?: string
  outcome?: GestaoAuditEntry['outcome']
  target?: GestaoAuditTarget
  machineId?: string
  from?: Date
  to?: Date
}

export type GestaoAuditView = Pick<
  GestaoAuditEntry,
  | 'correlationId'
  | 'operatorId'
  | 'role'
  | 'action'
  | 'outcome'
  | 'reason'
  | 'target'
  | 'targetErased'
  | 'termHmac'
> & { id: string; at: string }

export type GestaoAuditPage = { entries: GestaoAuditView[]; nextCursor: string | null }

const PAGE_MAX = 100

export async function readGestaoAudit(
  options: { filter?: GestaoAuditFilter; limit?: number; before?: string } = {},
): Promise<GestaoAuditPage> {
  const limit = Math.max(1, Math.min(PAGE_MAX, Math.floor(options.limit ?? 50)))
  const f = options.filter ?? {}
  const at: Record<string, Date> = {}

  if (f.from) at.$gte = f.from
  if (f.to) at.$lt = f.to
  if (options.before !== undefined && !ObjectId.isValid(options.before))
    throw new RangeError('invalid cursor')
  const query: Record<string, unknown> = {
    ...(f.operatorId ? { operatorId: f.operatorId } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(f.outcome ? { outcome: f.outcome } : {}),
    ...(f.target ? { 'target.kind': f.target.kind, 'target.id': f.target.id } : {}),
    ...(f.machineId ? { 'target.kind': 'machine', 'target.id': f.machineId } : {}),
    ...(Object.keys(at).length ? { at } : {}),
    ...(options.before ? { _id: { $lt: new ObjectId(options.before) } } : {}),
  }
  const rows = await gestaoAudit()
    .find(query)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .toArray()
  const shown = rows.slice(0, limit)

  return {
    // A closed list of fields: one added to the record later is not shown until it is chosen here.
    entries: shown.map((row) => ({
      id: (row._id as ObjectId).toHexString(),
      at: row.at.toISOString(),
      correlationId: row.correlationId,
      operatorId: row.operatorId,
      role: row.role,
      action: row.action,
      outcome: row.outcome,
      ...(row.reason ? { reason: row.reason } : {}),
      ...(row.target ? { target: { kind: row.target.kind, id: row.target.id } } : {}),
      ...(row.targetErased ? { targetErased: true as const } : {}),
      ...(row.termHmac ? { termHmac: row.termHmac } : {}),
    })),
    nextCursor:
      rows.length > limit
        ? ((shown.at(-1)?._id as ObjectId | undefined)?.toHexString() ?? null)
        : null,
  }
}
