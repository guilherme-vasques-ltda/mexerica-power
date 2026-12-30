import { tokenUsageWindow } from '../../views/settings/tokenUsagePresentation.ts'

import type { TeamUsageQuery, TeamUsageRow } from '../../types/usage'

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
  const totals = new Map(days.map((date) => [date, 0]))

  for (const row of rows) {
    const time = row?.keys?.time

    if (!time || !totals.has(time) || !Number.isFinite(row.totalTokens) || row.totalTokens < 0)
      return undefined
    totals.set(time, (totals.get(time) ?? 0) + row.totalTokens)
  }

  const values = [...totals.values()]
  const peak = Math.max(...values)

  return {
    from: days[0]!,
    through: days.at(-1)!,
    activeDays: values.filter((value) => value > 0).length,
    distribution: values.map((value) => (peak ? value / peak : 0)),
  }
}
