#!/usr/bin/env bun
// Measures how the Mexerica Plugins catalog spreads over our grid categories, with the same
// filters and category map the server uses (`service` in src/mexerica/composio-catalog.ts).
//
// Run from apps/backend by whoever holds the catalog key, with the backend's own environment
// (a backend pod, or the local .env). The key comes from the backend config
// (NUPHOS_COMPOSIO_API_KEY), never from this file, and is never printed; the database is not
// opened, but the config still asks for MONGODB_URI to be set:
//
//   bun --env-file=.env scripts/catalog-category-report.ts
//
// Read-only: it pages through GET /toolkits (1000 per page) and prints counts, nothing else.

import { config } from '../src/config'
import { composioRequest } from '../src/lib/composio'
import { isMappedCategory, providerCategories } from '../src/mexerica/composio-catalog-categories'
import { service, toolkitSchema } from '../src/mexerica/composio-catalog'
import { migratedCatalogToolkits } from '../src/mexerica/composio-google-toolkits'

const pageLimit = 1000
const maxPages = 50
const topUnmapped = 30

type Page = { items?: unknown; next_cursor?: unknown }

export type CategoryReport = {
  listed: number
  withProviderCategory: number
  byCategory: Record<string, number>
  withoutCategory: number
  unmappedProviderCategories: [string, number][]
  skipped: number
}

/** Counts every listed service across the pages `readPage` hands back, cursor by cursor. */
export async function categoryReport(
  readPage: (cursor: string | null) => Promise<Page>,
  migrated: readonly string[] = [],
): Promise<CategoryReport> {
  const byCategory: Record<string, number> = {}
  const unmapped = new Map<string, number>()
  let listed = 0
  let withProviderCategory = 0
  let withoutCategory = 0
  let skipped = 0
  let cursor: string | null = null

  for (let read = 0; read < maxPages; read++) {
    const page = await readPage(cursor)

    for (const raw of Array.isArray(page.items) ? page.items : []) {
      const parsed = toolkitSchema.safeParse(raw)

      if (!parsed.success) {
        skipped++
        continue
      }
      const [listedService] = service(parsed.data, false, migrated)

      if (!listedService) continue
      listed++
      const keys = providerCategories(parsed.data.meta.categories)

      if (keys.length) withProviderCategory++
      for (const key of new Set(keys)) {
        if (!isMappedCategory(key)) unmapped.set(key, (unmapped.get(key) ?? 0) + 1)
      }
      if ('category' in listedService && listedService.category) {
        byCategory[listedService.category] = (byCategory[listedService.category] ?? 0) + 1
      } else {
        withoutCategory++
      }
    }

    cursor = typeof page.next_cursor === 'string' && page.next_cursor ? page.next_cursor : null
    if (!cursor) break
  }

  return {
    listed,
    withProviderCategory,
    byCategory,
    withoutCategory,
    unmappedProviderCategories: [...unmapped]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, topUnmapped),
    skipped,
  }
}

export function formatReport(report: CategoryReport) {
  const lines = [
    `Services listed: ${report.listed}`,
    `With a provider category: ${report.withProviderCategory}`,
    'By our category:',
    ...Object.entries(report.byCategory)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([category, count]) => `  ${category}: ${count}`),
    `Without our category ("More services"): ${report.withoutCategory}`,
    `Unmapped provider categories (top ${topUnmapped}):`,
    ...report.unmappedProviderCategories.map(([key, count]) => `  ${key}: ${count}`),
  ]

  if (report.skipped) lines.push(`Toolkits skipped as unreadable: ${report.skipped}`)

  return lines.join('\n')
}

async function main() {
  if (!config.byos.composio.apiKey?.trim()) {
    console.error('Set NUPHOS_COMPOSIO_API_KEY in the backend environment to run this report.')
    process.exit(1)
  }

  const report = await categoryReport((cursor) => {
    const params = new URLSearchParams({ type: 'native', limit: String(pageLimit) })

    if (cursor) params.set('cursor', cursor)

    return composioRequest<Page>('GET', `/toolkits?${params.toString()}`)
  }, migratedCatalogToolkits())

  console.log(formatReport(report))
}

if (import.meta.main) await main()
