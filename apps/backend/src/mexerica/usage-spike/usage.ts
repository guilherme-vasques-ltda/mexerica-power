// The person's own use in one team, read through the team usage query (MEP-1775).
import { USAGE_SPIKE_RULE } from '@/config/mexerica-usage-spike'
import { usageNames } from '@/lib/agent/usage-names'
import { queryTeamUsage } from '@/lib/agent/usage-query'

import { localDay } from '../berga/brief-policy'

import type { UsageDay, UsageSpike } from './decide'
import type { UsageDimension, UsageQueryRow } from '@/lib/agent/usage-query'
import type { NuphosTeamRole } from '@/lib/identity/types'

const DAY_MS = 86_400_000

type Person = { userId: string; teamId: string; timeZone: string }

const read = (
  { userId, teamId, timeZone }: Person,
  now: Date,
  days: number,
  groupBy: UsageDimension[],
) =>
  queryTeamUsage(teamId, {
    from: new Date(now.getTime() - days * DAY_MS),
    to: new Date(now.getTime() + 1),
    bucket: 'day',
    timeZone,
    groupBy,
    filters: { member: [userId] },
    viewerId: userId,
  })

/** Each day of the window by the person's own calendar, today included. */
export async function readUsageDays(person: Person, now: Date): Promise<UsageDay[]> {
  // Two days more than the window, so its first day is read whole; the rule drops the extra ones.
  const rows = await read(person, now, USAGE_SPIKE_RULE.days + 2, [])

  return rows.map((row) => ({
    day: localDay(new Date(row.keys.time!), person.timeZone),
    tokens: row.totalTokens,
    ...(row.costUsd === undefined ? {} : { costUsd: row.costUsd }),
  }))
}

export type TopConversation = { sessionId: string; title: string }

/** The conversation that weighed most today; null when this person may not see its name. */
export async function readTopConversation(
  person: Person & { teamRole: NuphosTeamRole },
  unit: UsageSpike['unit'],
  now: Date,
): Promise<TopConversation | null> {
  const today = localDay(now, person.timeZone)
  const amount = (row: UsageQueryRow) => (unit === 'cost' ? (row.costUsd ?? 0) : row.totalTokens)
  const [top] = (await read(person, now, 2, ['conversation']))
    .filter((row) => localDay(new Date(row.keys.time!), person.timeZone) === today)
    .sort((a, b) => amount(b) - amount(a))
  const sessionId = top?.keys.conversation

  if (!top || !sessionId) return null
  const names = await usageNames(person.teamId, person, ['conversation'], [top])
  const title = names.conversation?.[sessionId]

  return title ? { sessionId, title } : null
}
