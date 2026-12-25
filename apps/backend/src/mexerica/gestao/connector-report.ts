// Which connectors are really used, by period and origin (MEP-1971): calls that ran, never what is
// only connected. Catalog actions of Mexerica Plugins come from the action record that already
// exists; everything else from the daily counter, which starts when it is turned on. No answer
// carries an account's id, name or e-mail, a team, a server's name or address, or a tool.
import { createHmac, hkdfSync } from 'node:crypto'

import { config } from '@/config'

import { actionLog } from '../composio-action-log'
import { composioConnections, PERSONAL_ROWS } from '../composio-connections'
import { connectorOf, originOf } from '../connector-usage/classify'
import { connectorUsage } from '../connector-usage/store'
import { officialMcpConnections } from '../official-mcp/store'

import type { ConnectorOrigin } from '../connector-usage/classify'

const DAY_MS = 86_400_000
const MAX_ACCOUNTS = 50

export const REPORT_DAYS = [7, 30, 90] as const
export type ReportDays = (typeof REPORT_DAYS)[number]

/** Services also connected outside the catalog: a count of catalog connections would be partial. */
const CONNECTED_ELSEWHERE = new Set([
  'gmail',
  'google-drive',
  'google-calendar',
  'outlook',
  'onedrive',
  'microsoft-teams',
  'trello',
  'figma',
  'canva',
  'supabase',
  'vercel',
])

export type ConnectorReport = {
  days: ReportDays
  /** First and last UTC day read, both included. */
  since: string
  until: string
  connectors: {
    origin: ConnectorOrigin
    connector: string
    /** Calls that ended without an error. */
    calls: number
    /** Calls that failed, or whose outcome is unknown. */
    failures: number
    /** Accounts with at least one call that worked. */
    accounts: number
    /** Of those, the ones that used it on two days or more. */
    recurring: number
    /** Accounts with a live connection today, used or not; null where that cannot be told. */
    connected: number | null
  }[]
  origins: { origin: ConnectorOrigin; calls: number; failures: number; accounts: number }[]
  /** The accounts that came back on most days; null while the server has no key for their codes. */
  accounts: {
    total: number
    rows: { code: string; calls: number; activeDays: number; lastDay: string; connectors: number }[]
  } | null
  /** Where the numbers start: they say nothing about any earlier day. */
  collection: { counting: boolean; countedSince: string | null; pluginsSince: string | null }
}

/** An account's code in this report only: keyed, so it cannot be recomputed from an id or e-mail. */
export function accountCodeFor(secret: Buffer) {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'gestao-connector-account', 32))

  return (userId: string) =>
    `c-${createHmac('sha256', key).update(userId.toLowerCase()).digest('hex').slice(0, 16)}`
}

type Group = {
  _id: { userId: string; origin?: unknown; connector: unknown }
  calls: number
  failures: number
  /** Days with at least one call that worked; null stands for the others. */
  days: (string | null)[]
}

const dayOf = (at: Date) => at.toISOString().slice(0, 10)

const worked = { $cond: [{ $gt: ['$calls', 0] }, '$day', null] }

function pluginGroups(from: Date, to: Date) {
  return actionLog()
    .aggregate<Group>(
      [
        { $match: { at: { $gte: from, $lte: to }, outcome: { $ne: 'denied' } } },
        {
          $project: {
            userId: { $toLower: '$ownerUserId' },
            connector: '$toolkit',
            day: { $dateToString: { format: '%Y-%m-%d', date: '$at' } },
            calls: { $cond: [{ $eq: ['$outcome', 'succeeded'] }, 1, 0] },
            failures: { $cond: [{ $eq: ['$outcome', 'succeeded'] }, 0, 1] },
          },
        },
        {
          $group: {
            _id: { userId: '$userId', connector: '$connector' },
            calls: { $sum: '$calls' },
            failures: { $sum: '$failures' },
            days: { $addToSet: worked },
          },
        },
      ],
      { allowDiskUse: true },
    )
    .toArray()
}

function countedGroups(since: string, until: string) {
  return connectorUsage()
    .aggregate<Group>(
      [
        { $match: { day: { $gte: since, $lte: until } } },
        {
          $group: {
            _id: { userId: '$userId', origin: '$origin', connector: '$connector' },
            calls: { $sum: '$calls' },
            failures: { $sum: '$failures' },
            days: { $addToSet: worked },
          },
        },
      ],
      { allowDiskUse: true },
    )
    .toArray()
}

type Live = { _id: string; accounts: number }

async function liveConnections() {
  const perConnector = (by: string) => [
    { $group: { _id: { connector: by, userId: { $toLower: '$userId' } } } },
    { $group: { _id: '$_id.connector', accounts: { $sum: 1 } } },
  ]
  const [catalog, official] = await Promise.all([
    composioConnections()
      .aggregate<Live>([
        { $match: { ...PERSONAL_ROWS, status: { $in: ['active', 'active_key'] } } },
        ...perConnector('$toolkit'),
      ])
      .toArray(),
    officialMcpConnections()
      .aggregate<Live>([{ $match: { status: 'active' } }, ...perConnector('$provider')])
      .toArray(),
  ])
  const live = new Map<string, number>()

  for (const row of catalog) {
    const connector = connectorOf(row._id)

    // Several services share the generic category: adding them up would count a person twice.
    if (connector !== 'custom' && connector !== 'unknown' && !CONNECTED_ELSEWHERE.has(connector))
      live.set(`plugins:${connector}`, row.accounts)
  }
  for (const row of official) live.set(`mcp:${connectorOf(row._id)}`, row.accounts)

  return live
}

type Tally = { calls: number; failures: number; days: Map<string, Set<string>> }

function tallyOf(map: Map<string, Tally>, key: string) {
  const found = map.get(key) ?? { calls: 0, failures: 0, days: new Map<string, Set<string>>() }

  map.set(key, found)

  return found
}

function add(tally: Tally, userId: string, group: Group) {
  tally.calls += group.calls
  tally.failures += group.failures
  const days = group.days.filter((day) => day !== null)

  if (!days.length) return
  const seen = tally.days.get(userId) ?? new Set<string>()

  for (const day of days) seen.add(day)
  tally.days.set(userId, seen)
}

export async function connectorReport(
  days: ReportDays,
  now: Date,
  accountCode: ((userId: string) => string) | null,
): Promise<ConnectorReport> {
  const until = dayOf(now)
  const from = new Date(Date.parse(until) - (days - 1) * DAY_MS)
  const since = dayOf(from)
  const [plugins, counted, live, firstCounted, firstPlugin] = await Promise.all([
    pluginGroups(from, now),
    countedGroups(since, until),
    liveConnections(),
    connectorUsage().findOne({}, { sort: { day: 1 }, projection: { day: 1 } }),
    actionLog().findOne({}, { sort: { at: 1 }, projection: { at: 1 } }),
  ])
  const byConnector = new Map<string, Tally>()
  const byOrigin = new Map<string, Tally>()
  const byAccount = new Map<string, { calls: number; days: Set<string>; used: Set<string> }>()

  for (const key of live.keys()) tallyOf(byConnector, key)
  for (const group of [
    ...plugins.map((row) => ({ ...row, _id: { ...row._id, origin: 'plugins' } })),
    ...counted,
  ]) {
    const { userId } = group._id
    const origin = originOf(group._id.origin)
    const key = `${origin}:${connectorOf(group._id.connector)}`

    add(tallyOf(byConnector, key), userId, group)
    add(tallyOf(byOrigin, origin), userId, group)
    if (!group.calls) continue
    const account = byAccount.get(userId) ?? { calls: 0, days: new Set(), used: new Set() }

    account.calls += group.calls
    account.used.add(key)
    for (const day of group.days) if (day !== null) account.days.add(day)
    byAccount.set(userId, account)
  }

  return {
    days,
    since,
    until,
    connectors: [...byConnector]
      .map(([key, tally]) => {
        const at = key.indexOf(':')

        return {
          origin: originOf(key.slice(0, at)),
          connector: key.slice(at + 1),
          calls: tally.calls,
          failures: tally.failures,
          accounts: tally.days.size,
          recurring: [...tally.days.values()].filter((seen) => seen.size > 1).length,
          connected: live.get(key) ?? null,
        }
      })
      .sort((a, b) => b.calls - a.calls || a.connector.localeCompare(b.connector)),
    origins: [...byOrigin]
      .map(([origin, tally]) => ({
        origin: originOf(origin),
        calls: tally.calls,
        failures: tally.failures,
        accounts: tally.days.size,
      }))
      .sort((a, b) => b.calls - a.calls),
    accounts: accountCode && {
      total: byAccount.size,
      rows: [...byAccount]
        .map(([userId, account]) => ({
          code: accountCode(userId),
          calls: account.calls,
          activeDays: account.days.size,
          lastDay: [...account.days].reduce((last, day) => (day > last ? day : last), since),
          connectors: account.used.size,
        }))
        .sort((a, b) => b.activeDays - a.activeDays || b.calls - a.calls)
        .slice(0, MAX_ACCOUNTS),
    },
    collection: {
      counting: config.mexericaConnectorUsage.enabled,
      countedSince: firstCounted?.day ?? null,
      pluginsSince: firstPlugin ? dayOf(firstPlugin.at) : null,
    },
  }
}
