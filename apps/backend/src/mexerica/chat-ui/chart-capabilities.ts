export const BASE_CHART_TYPES = ['area', 'bar', 'line'] as const
export const EXTRA_CHART_TYPES = ['pie', 'donut'] as const
export const ALL_CHART_TYPES = [...BASE_CHART_TYPES, ...EXTRA_CHART_TYPES] as const

export type BaseChartType = (typeof BASE_CHART_TYPES)[number]
export type ChartType = (typeof ALL_CHART_TYPES)[number]

const ALL_CHART_TYPE_SET: ReadonlySet<string> = new Set(ALL_CHART_TYPES)

/** Sanitizes `clientCapabilities.chartTypes` into a canonical list of known chart types. */
export function normalizeClientChartTypes(raw: unknown): ChartType[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const seen = new Set<ChartType>()

  for (const entry of raw) {
    if (typeof entry === 'string' && ALL_CHART_TYPE_SET.has(entry)) {
      seen.add(entry as ChartType)
    }
  }
  if (seen.size === 0) return undefined

  return ALL_CHART_TYPES.filter((type) => seen.has(type))
}

/**
 * Resolves the chart types offered to the model for this turn.
 * Clients that omit `chartTypes` only receive the legacy set (`area`, `bar`, `line`).
 */
export function resolveAllowedChartTypes(
  announced?: readonly string[],
): [ChartType, ...ChartType[]] {
  const normalized = normalizeClientChartTypes(announced)

  if (!normalized) return [...BASE_CHART_TYPES]
  const extras = EXTRA_CHART_TYPES.filter((type) => normalized.includes(type))

  return [...BASE_CHART_TYPES, ...extras]
}

/**
 * For conversations with multiple connected devices, computes the smallest common
 * set of supported chart types so no device receives an unsupported chart.
 */
export function intersectClientChartTypes(
  participants: readonly (readonly string[] | undefined)[],
): [ChartType, ...ChartType[]] {
  if (participants.length === 0) return [...BASE_CHART_TYPES]
  const sets = participants.map((entry) => new Set(resolveAllowedChartTypes(entry)))
  const commonExtras = EXTRA_CHART_TYPES.filter((type) => sets.every((set) => set.has(type)))

  return [...BASE_CHART_TYPES, ...commonExtras]
}

export type PieFallbackInput = {
  title: string
  xKey: string
  series: readonly { key: string; label?: string }[]
  data: readonly Record<string, string | number | null>[]
}

/** Formats a pie/donut chart as a descending text list: `Label — value (xx%)`. */
export function formatPieChartFallback(payload: PieFallbackInput): string {
  const seriesKey = payload.series[0]?.key

  if (!seriesKey) return payload.title

  const items = payload.data
    .map((row) => {
      const label = String(row[payload.xKey] ?? '').trim()
      const raw = row[seriesKey]
      const value = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0

      return { label, value }
    })
    .filter((item) => item.label.length > 0 || item.value > 0)
    .sort((a, b) => b.value - a.value)

  const total = items.reduce((sum, item) => sum + item.value, 0)
  const lines = items.map((item) => {
    const pct = total > 0 ? Math.round((item.value / total) * 100) : 0

    return `- ${item.label} — ${String(item.value)} (${String(pct)}%)`
  })

  return lines.length > 0 ? `${payload.title}\n${lines.join('\n')}` : payload.title
}
