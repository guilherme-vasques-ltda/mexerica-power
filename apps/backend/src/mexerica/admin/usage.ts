import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'
import { aiGatewayUsage } from '@/mexerica/ai-gateway-store'
import { transcriptionUsage, usageMonth } from '@/mexerica/transcription/store'

import { idsFrom } from './ids'

export const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/
const MONTHS_SHOWN = 12
const TOP_PEOPLE = 20

export type PlanRow = { plan: string; requests: number; costUsd: number }

export type PersonUsage = {
  userId: string
  teamName: string | null
  aiRequests: number
  aiTokens: number
  aiCostUsd: number
  transcriptionMinutes: number
  translationChars: number
}

export type MonthUsage = {
  month: string
  months: string[]
  timezone: 'UTC'
  ai: {
    requests: number
    failed: number
    promptTokens: number
    completionTokens: number
    costUsd: number
    people: number
    byPlan: PlanRow[]
  }
  transcription: { minutes: number; chars: number; people: number }
  topPeople: PersonUsage[]
}

type AiPersonRow = {
  _id: string
  requests: number
  failed: number
  promptTokens: number
  completionTokens: number
  tokens: number
  costUsd: number
  teamId: string | null
}

/** The month key and the eleven before it, newest first, in UTC. */
export function recentMonths(now: Date, count = MONTHS_SHOWN): string[] {
  return Array.from({ length: count }, (_, back) =>
    usageMonth(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))),
  )
}

function monthBounds(month: string): { since: Date; until: Date } {
  const [year, index] = month.split('-').map(Number) as [number, number]

  return {
    since: new Date(Date.UTC(year, index - 1, 1)),
    until: new Date(Date.UTC(year, index, 1)),
  }
}

function inMonth(month: string) {
  const { since, until } = monthBounds(month)

  return {
    _id: { $gte: idsFrom(since), $lt: idsFrom(until, 1) },
    createdAt: { $gte: since, $lt: until },
  }
}

async function aiByPerson(month: string) {
  return aiGatewayUsage()
    .aggregate<AiPersonRow>([
      { $match: inMonth(month) },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: '$userId',
          requests: { $sum: 1 },
          failed: { $sum: { $cond: [{ $gte: ['$status', 400] }, 1, 0] } },
          promptTokens: { $sum: '$promptTokens' },
          completionTokens: { $sum: '$completionTokens' },
          tokens: { $sum: '$totalTokens' },
          costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
          teamId: { $last: '$teamId' },
        },
      },
    ])
    .toArray()
}

async function aiByPlan(month: string): Promise<PlanRow[]> {
  const rows = await aiGatewayUsage()
    .aggregate<{ _id: string | null; requests: number; costUsd: number }>([
      { $match: inMonth(month) },
      {
        $group: {
          _id: '$plan',
          requests: { $sum: 1 },
          costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
        },
      },
      { $sort: { requests: -1 } },
    ])
    .toArray()

  return rows.map((row) => ({
    plan: row._id || 'none',
    requests: row.requests,
    costUsd: row.costUsd,
  }))
}

async function teamNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const valid = [...new Set(ids)].filter((id): id is string => Boolean(id && ObjectId.isValid(id)))

  if (!valid.length) return new Map()
  const rows = await teams()
    .find({ _id: { $in: valid.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
    .toArray()

  return new Map(rows.map((row) => [row._id.toHexString(), row.name]))
}

const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((n, row) => n + pick(row), 0)

/**
 * The month's use of the services Mexerica pays for: the included AI models and the managed
 * transcription and translation. Totals, and the people who used the most, by internal id only.
 */
export async function monthUsage(month: string, now = new Date()): Promise<MonthUsage> {
  const [ai, plans, transcription] = await Promise.all([
    aiByPerson(month),
    aiByPlan(month),
    transcriptionUsage()
      .find({ month }, { projection: { userId: 1, minutes: 1, chars: 1 } })
      .toArray(),
  ])
  const people = new Map<string, PersonUsage>()
  const person = (userId: string): PersonUsage => {
    const known = people.get(userId)

    if (known) return known
    const fresh: PersonUsage = {
      userId,
      teamName: null,
      aiRequests: 0,
      aiTokens: 0,
      aiCostUsd: 0,
      transcriptionMinutes: 0,
      translationChars: 0,
    }

    people.set(userId, fresh)

    return fresh
  }

  for (const row of ai)
    Object.assign(person(row._id), {
      aiRequests: row.requests,
      aiTokens: row.tokens,
      aiCostUsd: row.costUsd,
    })
  for (const row of transcription) {
    Object.assign(person(row.userId), {
      transcriptionMinutes: row.minutes,
      translationChars: row.chars ?? 0,
    })
  }
  const top = [...people.values()]
    .sort(
      (a, b) =>
        b.aiCostUsd - a.aiCostUsd ||
        b.transcriptionMinutes - a.transcriptionMinutes ||
        b.translationChars - a.translationChars ||
        b.aiRequests - a.aiRequests,
    )
    .slice(0, TOP_PEOPLE)
  const teamOf = new Map(ai.map((row) => [row._id, row.teamId]))
  const names = await teamNames(top.map((row) => teamOf.get(row.userId) ?? null))

  for (const row of top) row.teamName = names.get(teamOf.get(row.userId) ?? '') ?? null

  return {
    month,
    months: recentMonths(now),
    timezone: 'UTC',
    ai: {
      requests: sum(ai, (row) => row.requests),
      failed: sum(ai, (row) => row.failed),
      promptTokens: sum(ai, (row) => row.promptTokens),
      completionTokens: sum(ai, (row) => row.completionTokens),
      costUsd: sum(ai, (row) => row.costUsd),
      people: ai.length,
      byPlan: plans,
    },
    transcription: {
      minutes: sum(transcription, (row) => row.minutes),
      chars: sum(transcription, (row) => row.chars ?? 0),
      people: transcription.filter((row) => row.minutes > 0 || (row.chars ?? 0) > 0).length,
    },
    topPeople: top,
  }
}
