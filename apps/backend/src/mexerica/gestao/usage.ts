// How much an account or a team used the metered services in the last 30 days, and where the
// included AI stands today. Counts only (requests, failures, units) by service and by whose key
// paid; never content, and not the internal cost estimate, which is no one's bill.
import { config } from '@/config'
import { db } from '@/lib/db'

import { nextUtcMidnight, utcDay } from '../ai-gateway-budget'
import { usageEvents } from '../metering/events'

const DAY_MS = 86_400_000

export const USAGE_WINDOW_DAYS = 30

export type GestaoUsageRow = {
  service: string
  keySource: 'ours' | 'own'
  requests: number
  failures: number
  units: Record<string, number>
}

export type GestaoUsage = {
  since: string
  until: string
  /** The meter can miss events: these are what was recorded, not a statement. */
  services: GestaoUsageRow[]
  /** The included AI today, for one account; null for a team or when the server does not offer it. */
  includedAi: {
    requestsToday: number
    requestLimit: number
    tokensToday: number
    tokenLimit: number
    resetsAt: string
  } | null
}

type Counter = { _id: string; count?: number; tokens?: number }

export async function usageOf(
  subject: { kind: 'account' | 'team'; id: string },
  now = new Date(),
): Promise<GestaoUsage> {
  const since = new Date(now.getTime() - USAGE_WINDOW_DAYS * DAY_MS)
  const match = {
    ...(subject.kind === 'account' ? { payerUserId: subject.id } : { teamId: subject.id }),
    at: { $gte: since, $lte: now },
  }
  const rows = await usageEvents()
    .aggregate<{
      _id: { service: string; keySource: 'ours' | 'own' }
      requests: number
      failures: number
      units: { k: string; v: number }[][]
    }>([
      { $match: match },
      {
        $group: {
          _id: { service: '$service', keySource: '$keySource' },
          requests: { $sum: 1 },
          failures: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          units: { $push: { $objectToArray: { $ifNull: ['$units', {}] } } },
        },
      },
      { $sort: { '_id.service': 1, '_id.keySource': 1 } },
    ])
    .toArray()
  const services = rows.map((row) => {
    const units: Record<string, number> = {}

    for (const list of row.units)
      for (const { k, v } of list) if (Number.isFinite(v)) units[k] = (units[k] ?? 0) + v

    return {
      service: row._id.service,
      keySource: row._id.keySource,
      requests: row.requests,
      failures: row.failures,
      units,
    }
  })
  const gateway = config.mexericaAiGateway
  let includedAi: GestaoUsage['includedAi'] = null

  if (subject.kind === 'account' && gateway.enabled) {
    const counter = await db()
      .collection<Counter>('mexerica_ai_gateway_counters')
      .findOne({ _id: `${subject.id}:${utcDay(now)}` })

    includedAi = {
      requestsToday: counter?.count ?? 0,
      requestLimit: gateway.dailyRequestsPerPerson,
      tokensToday: counter?.tokens ?? 0,
      tokenLimit: gateway.dailyTokensPerPerson,
      resetsAt: nextUtcMidnight(now).toISOString(),
    }
  }

  return { since: since.toISOString(), until: now.toISOString(), services, includedAi }
}
