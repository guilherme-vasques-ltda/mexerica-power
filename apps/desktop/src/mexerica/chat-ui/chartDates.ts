import { createContext } from 'react'

import type { ChartPayload } from '../../components/agent/chartPayload.ts'

export const ResponseCharts = createContext<string | undefined>(undefined)

/** Only complete, unambiguous calendar dates may point into a different series. */
export function dateGroup({ type, data, xKey }: ChartPayload, group?: string) {
  if (!group || type === 'pie' || type === 'donut' || !data.length) return undefined
  const keys = new Set<string>()

  for (const row of data) {
    const key = row[xKey]

    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(key) || keys.has(key))
      return undefined
    const day = new Date(key)

    if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== key) return undefined
    keys.add(key)
  }

  return group
}
