export const BASE_CHART_TYPES = ['area', 'bar', 'line'] as const
export const EXTRA_CHART_TYPES = ['pie', 'donut'] as const
export const ALL_CHART_TYPES = [...BASE_CHART_TYPES, ...EXTRA_CHART_TYPES] as const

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
