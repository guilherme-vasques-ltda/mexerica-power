// The cloud computers of this server in numbers, for the management area: how many are on, for how
// long and what that costs at the configured price. Counted from the server's own records, up to
// now; it is not the provider's invoice.
import { config } from '@/config'

import { cloudMachines } from '../box-drivers/machines'

import { dayStart, monthStart, spansSince, totalMicros, totalSeconds } from './spans'

import type { CloudWorkSpan } from './spans'

export type CloudWorkReport = {
  asOf: string
  enabled: boolean
  /** On or starting now, and how many more sleep with their disk kept. */
  on: number
  asleep: number
  /** Of those asleep, how many hold files that could not be kept: none of them goes by itself. */
  unsaved: number
  today: { hours: number; micros: number; limitMicros: number | null }
  month: { hours: number; micros: number }
  /** Teams with time this month, the most first. */
  teams: { id: string; on: number; hours: number; micros: number }[]
}

const SHOWN_TEAMS = 50

/** A span as used until now: one still on was granted time it may not use. */
const untilNow = (span: CloudWorkSpan, now: Date): CloudWorkSpan =>
  !span.to && span.until > now ? { ...span, until: now } : span

export async function cloudWorkReport(now: Date): Promise<CloudWorkReport> {
  const month = monthStart(now)
  const day = dayStart(now)
  const [found, computers, unsaved] = await Promise.all([
    spansSince(month),
    cloudMachines().countDocuments({ workId: { $exists: true } }),
    cloudMachines().countDocuments({ workId: { $exists: true }, unkept: { $exists: true } }),
  ])
  const spans = found.map((span) => untilNow(span, now))
  const open = (rows: CloudWorkSpan[]) => rows.filter((span) => !span.to).length
  const used = (rows: CloudWorkSpan[], since: Date) => ({
    hours: totalSeconds(rows, since) / 3_600,
    micros: Math.round(totalMicros(rows, since)),
  })
  const on = open(spans)
  const { enabled, provider } = config.mexericaCloudWork

  return {
    asOf: now.toISOString(),
    enabled,
    on,
    asleep: Math.max(0, computers - on),
    unsaved,
    today: { ...used(spans, day), limitMicros: provider?.dailyMicros ?? null },
    month: used(spans, month),
    teams: [...Map.groupBy(spans, (span) => span.teamId)]
      .map(([id, rows]) => ({ id, on: open(rows), ...used(rows, month) }))
      .toSorted((a, b) => b.hours - a.hours)
      .slice(0, SHOWN_TEAMS),
  }
}
