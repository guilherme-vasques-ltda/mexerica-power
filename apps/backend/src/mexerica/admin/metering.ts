import { agentConversations } from '@/lib/agent/db'
import { usageEvents } from '@/mexerica/metering/events'

import { monthBounds, recentMonths, teamNames } from './usage'

import type { KeySource, UsageService } from '@/mexerica/metering/events'

const TOP = 20

export type ServiceRow = {
  service: UsageService
  keySource: KeySource
  events: number
  failed: number
  people: number
  units: Record<string, number>
  costUsd: number
  /** Events on our key with no price: the table is missing one. */
  unpriced: number
}

export type DayRow = { day: string; events: number; costUsd: number }

export type CostRow = { id: string; name: string | null; events: number; costUsd: number }

export type MeteringReport = {
  month: string
  months: string[]
  timezone: 'UTC'
  totals: { events: number; costUsd: number; ownKeyEvents: number }
  services: ServiceRow[]
  days: DayRow[]
  payers: CostRow[]
  teams: CostRow[]
  bots: CostRow[]
}

type Group = { _id: string | null; events: number; costUsd: number }

async function services(match: object): Promise<ServiceRow[]> {
  const [rows, units] = await Promise.all([
    usageEvents()
      .aggregate<{
        _id: { service: UsageService; keySource: KeySource }
        events: number
        failed: number
        payers: string[]
        costUsd: number
        unpriced: number
      }>([
        { $match: match },
        {
          $group: {
            _id: { service: '$service', keySource: '$keySource' },
            events: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
            payers: { $addToSet: '$payerUserId' },
            costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
            unpriced: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$keySource', 'ours'] }, { $eq: ['$costUsd', null] }] },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $sort: { costUsd: -1, events: -1 } },
      ])
      .toArray(),
    usageEvents()
      .aggregate<{ _id: { service: string; keySource: string; unit: string }; count: number }>([
        { $match: match },
        { $project: { service: 1, keySource: 1, unit: { $objectToArray: '$units' } } },
        { $unwind: '$unit' },
        {
          $group: {
            _id: { service: '$service', keySource: '$keySource', unit: '$unit.k' },
            count: { $sum: '$unit.v' },
          },
        },
      ])
      .toArray(),
  ])

  return rows.map(({ _id, payers, ...row }) => ({
    service: _id.service,
    keySource: _id.keySource,
    ...row,
    people: payers.length,
    units: Object.fromEntries(
      units
        .filter((u) => u._id.service === _id.service && u._id.keySource === _id.keySource)
        .map((u) => [u._id.unit, u.count]),
    ),
  }))
}

function grouped(match: object, key: string, limit = TOP) {
  return usageEvents()
    .aggregate<Group>([
      { $match: { ...match, [key]: { $type: 'string' } } },
      {
        $group: {
          _id: `$${key}`,
          events: { $sum: 1 },
          costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
        },
      },
      { $sort: { costUsd: -1, events: -1 } },
      { $limit: limit },
    ])
    .toArray()
}

async function botNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await agentConversations()
    .find({ sessionId: { $in: ids } }, { projection: { _id: 0, sessionId: 1, title: 1 } })
    .toArray()

  return new Map(rows.map((row) => [row.sessionId, row.title]))
}

const named = (rows: Group[], names: Map<string, string>): CostRow[] =>
  rows.map((row) => ({
    id: row._id ?? '',
    name: names.get(row._id ?? '') ?? null,
    events: row.events,
    costUsd: row.costUsd,
  }))

/**
 * The month's metered use, for the management panel: per service and key, per day, and who, which
 * team and which Bot cost the most. Ids and sums only; names only for teams and Bots.
 */
export async function meteringReport(month: string, now = new Date()): Promise<MeteringReport> {
  const { since, until } = monthBounds(month)
  const match = { at: { $gte: since, $lt: until } }
  const [byService, days, payers, teams, bots] = await Promise.all([
    services(match),
    usageEvents()
      .aggregate<Group>([
        { $match: match },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: 'UTC' } },
            events: { $sum: 1 },
            costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    grouped(match, 'payerUserId'),
    grouped(match, 'teamId'),
    grouped(match, 'botId'),
  ])
  const [teamName, botName] = await Promise.all([
    teamNames(teams.map((row) => row._id)),
    botNames(bots.map((row) => row._id ?? '')),
  ])
  const sum = (pick: (row: ServiceRow) => number) => byService.reduce((n, r) => n + pick(r), 0)

  return {
    month,
    months: recentMonths(now),
    timezone: 'UTC',
    totals: {
      events: sum((r) => r.events),
      costUsd: sum((r) => r.costUsd),
      ownKeyEvents: sum((r) => (r.keySource === 'own' ? r.events : 0)),
    },
    services: byService,
    days: days.map((row) => ({ day: row._id ?? '', events: row.events, costUsd: row.costUsd })),
    payers: named(payers, new Map()),
    teams: named(teams, teamName),
    bots: named(bots, botName),
  }
}
