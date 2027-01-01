// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { TRIGGER_TYPES } from './trigger-db-types'

import type { AgentTrigger } from './trigger-db-types'
import type { Collection } from 'mongodb'

export type {
  AgentTrigger,
  ComposioTriggerBinding,
  TriggerSource,
  TriggerSourceContext,
  TriggerType,
} from './trigger-db-types'
export type { WebhookAuthMode } from '@/mexerica/webhook-inbound/types'
export { TRIGGER_TYPES } from './trigger-db-types'

const COLLECTION = 'agent_triggers'

export const agentTriggers = (): Collection<AgentTrigger> =>
  db().collection<AgentTrigger>(COLLECTION)

/** Excludes rows left by the removed database-alert feature, which must never be listed or run. */
export const liveTriggerShapeFilter = {
  triggerType: { $in: [...TRIGGER_TYPES] },
  databaseAlert: { $exists: false },
}

export function isRetiredTriggerShape(trigger: AgentTrigger): boolean {
  return !TRIGGER_TYPES.includes(trigger.triggerType) || 'databaseAlert' in trigger
}

/** Older rows cannot tell a schedule change from any other edit. */
export function triggerScheduleSince(
  trigger: Pick<AgentTrigger, 'createdAt' | 'updatedAt' | 'scheduleEffectiveAt'>,
): Date {
  const since = trigger.scheduleEffectiveAt ?? trigger.updatedAt

  return since > trigger.createdAt ? since : trigger.createdAt
}

/** Mongo selector that treats legacy triggers without a revision as zero. */
export function triggerConfigRevisionFilter(
  revision: number,
):
  | { configRevision: number }
  | { $or: ({ configRevision: number } | { configRevision: { $exists: false } })[] } {
  return revision === 0
    ? { $or: [{ configRevision: 0 }, { configRevision: { $exists: false } }] }
    : { configRevision: revision }
}

export async function setupTriggerIndexes(): Promise<void> {
  const c = agentTriggers()

  try {
    // Execution status was introduced after triggers already existed.
    await c.updateMany(
      { executionAuthorizationStatus: { $exists: false } },
      { $set: { executionAuthorizationStatus: 'unchecked' } },
    )
    await c.createIndex({ userId: 1, createdAt: -1 }, { background: true })
    await c.createIndex({ userId: 1, teamId: 1, createdAt: -1 }, { background: true })
    await c.createIndex(
      { teamId: 1, createdAt: -1 },
      { background: true, name: 'trigger_team_createdAt' },
    )
    await c.createIndex({ triggerType: 1, enabled: 1 }, { background: true })
    await c.createIndex(
      { 'reserveWait.until': 1 },
      {
        name: 'trigger_reserve_due',
        partialFilterExpression: { 'reserveWait.until': { $exists: true } },
      },
    )
    await c.createIndex(
      { 'routineReconnect.dispatchAfter': 1 },
      {
        name: 'trigger_reconnect_dispatch',
        partialFilterExpression: { 'routineReconnect.dispatchAfter': { $exists: true } },
      },
    )
    // Idempotent automation: one trigger per dedupeKey. Partial so the vast
    // majority of rows (no key) stay out of the index.
    await c.createIndex(
      { dedupeKey: 1 },
      {
        unique: true,
        partialFilterExpression: { dedupeKey: { $exists: true } },
        background: true,
        name: 'trigger_dedupe_key_unique',
      },
    )
    // Composio deliveries are routed by the instance id Composio gave the Trigger.
    await c.createIndex(
      { 'composio.triggerInstanceId': 1 },
      {
        partialFilterExpression: { 'composio.triggerInstanceId': { $exists: true } },
        background: true,
        name: 'trigger_composio_instance',
      },
    )
    // A disconnected or expired connection pauses the Triggers that watch it.
    await c.createIndex(
      { 'composio.connectedAccountId': 1 },
      {
        partialFilterExpression: { 'composio.connectedAccountId': { $exists: true } },
        background: true,
        name: 'trigger_composio_account',
      },
    )
    // Expiry sweep scans enabled triggers whose expiresAt has passed.
    await c.createIndex(
      { enabled: 1, expiresAt: 1 },
      {
        partialFilterExpression: { expiresAt: { $exists: true } },
        background: true,
        name: 'trigger_expiry_sweep',
      },
    )
  } catch (err) {
    logError('agent.trigger.indexes_create_failed', err)
  }
}

export function generateWebhookSecret(): string {
  return randomBytes(32).toString('hex')
}
