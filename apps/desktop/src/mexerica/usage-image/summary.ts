import { tokenUsageWindow } from '../../views/settings/tokenUsagePresentation.ts'

import type { TeamUsageQuery, TeamUsageRow } from '../../types/usage'

const DAY_MS = 24 * 60 * 60 * 1000

export type UsageImage = {
  from: string
  through: string
  activeDays: number
  distribution: number[]
}

export function usageImageWindow(now: Date) {
  const span = tokenUsageWindow(now)
  const start = new Date(span.from)
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  const query: TeamUsageQuery = { ...span, bucket: 'day', timeZone }
  const days = Array.from({ length: 30 }, (_, index) =>
    new Date(start.getFullYear(), start.getMonth(), start.getDate() + index).toISOString(),
  )

  return { query, days }
}

/** Reduces team totals to the fields the preview and PNG may contain. */
export function usageImageSummary(
  days: string[],
  rows: TeamUsageRow[],
): UsageImage | null | undefined {
  if (!Array.isArray(rows)) return undefined
  if (rows.length === 0) return null
  const starts = days.map((day) => Date.parse(day))
  const values = days.map(() => 0)

  for (const row of rows) {
    // The server may keep older time zone rules, which move the start of a day by an hour. At the
    // edges of the period, that hour comes back as part of the day before or after it.
    const time = Date.parse(row?.keys?.time ?? '')
    const distances = starts.map((start) => Math.abs(start - time))
    const distance = Math.min(...distances)
    const day = distances.indexOf(distance)

    if (day < 0 || distance > DAY_MS || !Number.isFinite(row.totalTokens) || row.totalTokens < 0)
      return undefined
    values[day] = (values[day] ?? 0) + row.totalTokens
  }

  const peak = Math.max(...values)

  return {
    from: days[0]!,
    through: days.at(-1)!,
    activeDays: values.filter((value) => value > 0).length,
    distribution: values.map((value) => (peak ? value / peak : 0)),
  }
}
