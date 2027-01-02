import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import type { MeteringSettings, UsageService } from '@/config/mexerica-metering'

export type { UsageService } from '@/config/mexerica-metering'

/** `ours`: the server's own key, we pay the provider. `own`: the person's key, nothing to us. */
export type KeySource = 'ours' | 'own'

/** Counts only: tokens, seconds, characters. Never content. */
export type UsageUnits = Record<string, number>

export type UsageInput = {
  /** One per provider call, so a retry or a second write counts once. */
  requestId: string
  service: UsageService
  provider: string
  model?: string
  /** Who would pay: the person who sent it, or the Bot's owner. */
  payerUserId: string
  /** Who asked, when not the payer. */
  actorUserId?: string
  teamId?: string | null
  botId?: string
  keySource: KeySource
  units: UsageUnits
  ok: boolean
  /** The caller's own estimate, used when the cost table has no price for this service. */
  estimatedCostUsd?: number | null
  at: Date
}

export type UsageEvent = {
  _id: string
  at: Date
  service: UsageService
  provider: string
  model: string | null
  payerUserId: string
  actorUserId: string | null
  teamId: string | null
  botId: string | null
  keySource: KeySource
  units: UsageUnits
  status: 'ok' | 'failed'
  costUsd: number | null
  priceVersion: string | null
}

/** Events older than this are removed by Mongo on its own. */
export const USAGE_RETENTION_DAYS = 395

export const usageEvents = () => db().collection<UsageEvent>('mexerica_usage_events')

let indexes: Promise<unknown> | undefined

const ready = () => {
  indexes ??= Promise.all([
    usageEvents().createIndex({ at: 1 }, { expireAfterSeconds: USAGE_RETENTION_DAYS * 86_400 }),
    usageEvents().createIndex({ payerUserId: 1, at: -1 }),
    usageEvents().createIndex({ actorUserId: 1, at: -1 }, { sparse: true }),
    usageEvents().createIndex({ teamId: 1, at: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/**
 * What one event cost us: nothing on the person's key; else its units at the table's prices, or
 * the caller's estimate when the table prices none of its units.
 */
export function costOf(
  input: Pick<UsageInput, 'service' | 'keySource' | 'units' | 'estimatedCostUsd'>,
  settings: MeteringSettings,
): { costUsd: number | null; priceVersion: string | null } {
  if (input.keySource === 'own') return { costUsd: null, priceVersion: null }
  // Free websearch recipes (e.g. DuckDuckGo, Exa public, direct fetch) explicitly report $0 and
  // must not be priced by a paid `web-search.queries` table entry.
  if (input.service === 'web-search' && input.estimatedCostUsd === 0) {
    return { costUsd: 0, priceVersion: null }
  }
  const table = settings.prices[input.service]

  const priced = table ? Object.entries(input.units).filter(([unit]) => unit in table) : []

  if (table && priced.length > 0) {
    const costUsd = priced.reduce((sum, [unit, count]) => sum + count * (table[unit] ?? 0), 0)

    return { costUsd, priceVersion: settings.priceVersion }
  }

  return { costUsd: input.estimatedCostUsd ?? null, priceVersion: null }
}

export function usageEvent(input: UsageInput, settings: MeteringSettings): UsageEvent {
  const units = Object.fromEntries(
    Object.entries(input.units).filter(([, count]) => Number.isFinite(count) && count > 0),
  )

  return {
    _id: `${input.service}:${input.requestId}`,
    at: input.at,
    service: input.service,
    provider: input.provider,
    model: input.model ?? null,
    payerUserId: input.payerUserId,
    actorUserId:
      input.actorUserId && input.actorUserId !== input.payerUserId ? input.actorUserId : null,
    teamId: input.teamId ?? null,
    botId: input.botId ?? null,
    keySource: input.keySource,
    units,
    status: input.ok ? 'ok' : 'failed',
    ...costOf({ ...input, units }, settings),
  }
}

/** Deleted, or its deletion asked for: no new row may name this person. */
async function personGone(userId: string): Promise<boolean> {
  if (await accountDeletionRequested(userId)) return true

  return (
    ObjectId.isValid(userId) &&
    !(await users().findOne({ _id: new ObjectId(userId) }, { projection: { _id: 1 } }))
  )
}

/** Deleted, or in its 30 days before erasure: no new row may name this team. */
const teamGone = async (teamId: string) =>
  ObjectId.isValid(teamId) &&
  !(await teams().findOne(
    { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
    { projection: { _id: 1 } },
  ))

const botGone = async (botId: string) =>
  !(await agentConversations().findOne({ sessionId: botId }, { projection: { _id: 1 } }))

/** Whether a person or the team an event names is deleted or being deleted. */
async function subjectGone(event: UsageEvent): Promise<boolean> {
  const people = [event.payerUserId, event.actorUserId].filter((id): id is string => Boolean(id))
  const gone = await Promise.all([
    ...people.map(personGone),
    event.teamId ? teamGone(event.teamId) : false,
  ])

  return gone.some(Boolean)
}

/**
 * Keeps one usage event, once per request id. Measuring never stands in the way of the service:
 * a failed write is logged and dropped. An event naming a person or team that is deleted or being
 * deleted is never kept: it is checked before the write and again after it, so an erasure that
 * ran meanwhile never finds the event left behind. A Bot that is gone is dropped from it.
 */
export async function recordUsage(input: UsageInput, settings?: MeteringSettings): Promise<void> {
  try {
    const event = usageEvent(input, settings ?? config.mexericaMetering)

    if (event.botId && (await botGone(event.botId))) event.botId = null
    if (await subjectGone(event)) return
    await ready()
    await usageEvents()
      .insertOne(event)
      .catch((error: unknown) => {
        if (!isDuplicateKey(error)) throw error
      })
    if (await subjectGone(event)) await usageEvents().deleteOne({ _id: event._id })
  } catch (error) {
    logError('mexerica.metering.record_failed', error, { service: input.service })
  }
}

export const eraseAccountUsage = (userId: string) =>
  usageEvents().deleteMany({ $or: [{ payerUserId: userId }, { actorUserId: userId }] })
