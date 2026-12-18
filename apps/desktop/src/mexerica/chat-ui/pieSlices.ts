import type { ChartPayload } from '../../components/agent/chartPayload'

export const MAX_PIE_SLICES = 12

export type PieSlice = {
  name: string
  value: number
  percentage: number
  color: string
}

export const PIE_SLICE_COLORS = [
  'rgb(var(--color-action-primary))',
  'rgb(var(--color-data-1))',
  'rgb(var(--color-status-success))',
  'rgb(var(--color-status-warning))',
  'rgb(var(--color-status-attention))',
  'rgb(var(--color-status-danger))',
  'rgba(var(--color-data-1), 0.72)',
  'rgba(var(--color-action-primary), 0.68)',
  'rgba(var(--color-status-success), 0.68)',
  'rgba(var(--color-status-warning), 0.68)',
  'rgb(var(--color-text-secondary))',
  'rgb(var(--color-text-tertiary))',
] as const

/**
 * Extracts validated pie/donut slices sorted descending by value.
 * Caps slices at 12 by grouping the tail into `otherLabel`.
 */
export function buildPieSlices(
  payload: ChartPayload,
  otherLabel: string,
): { slices: PieSlice[]; total: number } | null {
  if (payload.series.length !== 1) return null
  const valueKey = payload.series[0].key
  const entries: { name: string; value: number }[] = []
  let total = 0

  for (const row of payload.data) {
    const rawValue = row[valueKey]

    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || rawValue < 0) return null
    const rawLabel = row[payload.xKey]
    const name = rawLabel == null ? '' : String(rawLabel).trim()

    entries.push({ name: name || '—', value: rawValue })
    total += rawValue
  }

  if (total <= 0) return null
  entries.sort((a, b) => b.value - a.value)

  const grouped =
    entries.length > MAX_PIE_SLICES
      ? [
          ...entries.slice(0, MAX_PIE_SLICES - 1),
          {
            name: otherLabel,
            value: entries.slice(MAX_PIE_SLICES - 1).reduce((sum, item) => sum + item.value, 0),
          },
        ]
      : entries

  const slices: PieSlice[] = grouped.map((item, index) => ({
    name: item.name,
    value: item.value,
    percentage: Math.round((item.value / total) * 1000) / 10,
    color: PIE_SLICE_COLORS[index % PIE_SLICE_COLORS.length],
  }))

  return { slices, total }
}

export function formatPieNumber(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString()
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 })
}
