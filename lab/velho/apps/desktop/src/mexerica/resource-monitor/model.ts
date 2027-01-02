import type { ResourceRow } from '../../../shared/mexerica/resource-monitor.ts'

export type NamedResourceRow = ResourceRow & { name: string; bot: string | null }
export type ResourceMetric = 'cpu' | 'memory'

export function shownRows(
  rows: readonly NamedResourceRow[],
  search: string,
  metric: ResourceMetric,
  locale: string,
) {
  const fold = (value: string) =>
    value.toLocaleLowerCase(locale).normalize('NFD').replace(/\p{M}/gu, '')
  const term = fold(search.trim())

  return rows
    .filter(({ name, bot }) => fold(name).includes(term) || (bot && fold(bot).includes(term)))
    .sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || a.name.localeCompare(b.name, locale))
}
