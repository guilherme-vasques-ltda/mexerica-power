import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

export const ACTIVITY_COLLECTION = 'mexerica_plugin_activity'
export const ACTIVITY_RETENTION_DAYS = 180

export const ACTIVITY_OPERATIONS = [
  'install',
  'uninstall',
  'activate',
  'deactivate',
  'revoke',
  'reconcile',
  'settings',
  'secret_write',
  'secret_use',
  'storage',
  'fetch',
  'job',
  'event',
  'tool',
  'approval',
] as const
export const ACTIVITY_OUTCOMES = ['started', 'ok', 'denied', 'failed'] as const
export const ACTIVITY_REASONS = [
  'ok',
  'awaiting_approval',
  'not_declared',
  'key_unavailable',
  'secret_missing',
  'quota_exceeded',
  'network_unavailable',
  'invalid_input',
  'conflict',
  'stale_generation',
  'incompatible',
  'cleanup_pending',
  'uncertain_effect',
  'retry_later',
  'late',
  'chain_limit',
  'not_authorized',
  'duplicate',
  'approval_missing',
  'too_large',
  'error',
] as const

export type ActivityOperation = (typeof ACTIVITY_OPERATIONS)[number]
export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number]
export type ActivityReason = (typeof ACTIVITY_REASONS)[number]

/** Everything an entry can say. There is no field for parameters, messages, addresses or stacks. */
export type ActivityEntry = {
  teamId: string
  pluginId: string
  instanceId: string
  /** The acting person's id; stored only as an opaque digest. */
  actor?: string
  operation: ActivityOperation
  outcome: ActivityOutcome
  reason: ActivityReason
  revision: number
}

export type ActivityRow = Omit<ActivityEntry, 'actor'> & {
  _id: string
  actor?: string
  at: Date
  expiresAt: Date
}

export type ActivitySink = { record(entry: ActivityEntry): Promise<void> }

const activity = () => db().collection<ActivityRow>(ACTIVITY_COLLECTION)
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    activity().createIndex({ teamId: 1, pluginId: 1, at: -1 }),
    activity().createIndex({ actor: 1 }, { sparse: true }),
    activity().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((err: unknown) => {
    ready = undefined
    throw err
  })

  return ready
}

/** The same person always maps to the same digest, so their rows can be found and erased. */
export const opaqueActor = (userId: string) =>
  sha256Hex(`mexerica-plugin-actor:${userId}`).slice(0, 32)

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

export const pluginActivity: ActivitySink & {
  forTeam(teamId: string, limit?: number): Promise<ActivityRow[]>
} = {
  /** The row is rebuilt field by field, so nothing outside the closed shape can be stored. */
  async record(entry) {
    if (
      !oneOf(ACTIVITY_OPERATIONS, entry.operation) ||
      !oneOf(ACTIVITY_OUTCOMES, entry.outcome) ||
      !oneOf(ACTIVITY_REASONS, entry.reason)
    )
      throw new RangeError('plugin activity entry is not valid')
    await indexes()
    const at = new Date()

    await activity().insertOne({
      _id: randomUUID(),
      teamId: entry.teamId,
      pluginId: entry.pluginId,
      instanceId: entry.instanceId,
      ...(entry.actor ? { actor: opaqueActor(entry.actor) } : {}),
      operation: entry.operation,
      outcome: entry.outcome,
      reason: entry.reason,
      revision: Number.isSafeInteger(entry.revision) ? entry.revision : 0,
      at,
      expiresAt: new Date(at.getTime() + ACTIVITY_RETENTION_DAYS * 86_400_000),
    })
  },

  async forTeam(teamId, limit = 100) {
    await indexes()

    return activity().find({ teamId }).sort({ at: -1 }).limit(Math.min(limit, 500)).toArray()
  },
}
