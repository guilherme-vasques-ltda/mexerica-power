import { agentConversations } from '@/lib/agent/db'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'

import { idsFrom } from './ids'

const DAY_MS = 86_400_000
const CACHE_MS = 60_000

export type ActivePeople = { day: number; week: number; month: number }

export type BotFigures = {
  total: number
  public: number
  active7d: number
  active30d: number
  created30d: number
}

export type AdminSummary = {
  generatedAt: string
  timezone: 'UTC'
  people: ActivePeople
  bots: BotFigures
}

/** A Bot, as read-state.ts isBot says: an agent conversation with a face that is not a channel. */
const BOT = { kind: { $ne: 'channel' as const }, avatar: { $type: 'string' as const } }

/**
 * People whose turn ran in the last day, 7 and 30 days: the human who sent it, or the owner of an
 * automated one. One pass over the 30 days, keeping each person's latest turn.
 */
export async function activePeople(now: Date): Promise<ActivePeople> {
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS)
  const rows = await agentTokenUsage()
    .aggregate<{ last: Date }>([
      { $match: { _id: { $gte: idsFrom(since(30)) }, createdAt: { $gte: since(30), $lte: now } } },
      { $group: { _id: { $ifNull: ['$actorUserId', '$userId'] }, last: { $max: '$createdAt' } } },
      { $match: { _id: { $type: 'string', $ne: '' } } },
      { $project: { _id: 0, last: 1 } },
    ])
    .toArray()
  const within = (days: number) => rows.filter((row) => row.last >= since(days)).length

  return { day: within(1), week: within(7), month: rows.length }
}

export async function botFigures(now: Date): Promise<BotFigures> {
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS)
  const count = (filter: Record<string, unknown>) =>
    agentConversations().countDocuments({ ...BOT, ...filter })
  const live = { archivedAt: { $exists: false } }
  const [total, isPublic, active7d, active30d, created30d] = await Promise.all([
    count(live),
    count({ ...live, public: true }),
    count({ ...live, lastActiveAt: { $gte: since(7) } }),
    count({ ...live, lastActiveAt: { $gte: since(30) } }),
    count({ ...live, createdAt: { $gte: since(30) } }),
  ])

  return { total, public: isPublic, active7d, active30d, created30d }
}

let cached: { expiresAt: number; value: AdminSummary } | null = null

/** Counted at most once a minute: the panel reads it on every open. */
export async function adminSummary(now = new Date()): Promise<AdminSummary> {
  if (cached && cached.expiresAt > now.getTime()) return cached.value
  const [people, bots] = await Promise.all([activePeople(now), botFigures(now)])
  const value: AdminSummary = { generatedAt: now.toISOString(), timezone: 'UTC', people, bots }

  cached = { expiresAt: now.getTime() + CACHE_MS, value }

  return value
}

export function forgetAdminSummary() {
  cached = null
}
