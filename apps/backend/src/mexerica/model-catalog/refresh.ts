import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { dailyRefreshDue, startDailyRefresh } from '../daily-refresh'

import { planReading } from './catalog'
import { readModelSources } from './sources'
import { mongoModelCatalogStore } from './store'

import type { SourceReading } from './catalog'
import type { ModelCatalogStore } from './store'

const LEASE_MS = 30 * 60 * 1000

/**
 * One reading of the public catalogs. A failed one throws and changes nothing: no model counts as
 * missing, and the last good catalog keeps answering.
 */
export async function refreshModelCatalog({
  store = mongoModelCatalogStore(),
  read = readModelSources,
  now = () => new Date(),
}: {
  store?: ModelCatalogStore
  read?: () => Promise<SourceReading[]>
  now?: () => Date
} = {}) {
  const started = now()

  if (!(await store.claim(started, new Date(started.getTime() + LEASE_MS)))) return false
  try {
    // Another instance may have read it between this one's check and its lease; a second reading
    // the same day would count a missing model twice.
    if (!(await dailyRefreshDue(store, started.getTime()))) return false
    const previous = await store.read()
    const next = planReading(previous, await read(), now())

    if (!(await store.save(next))) return false
    logEvent('info', 'mexerica.model_catalog.refreshed', {
      version: next.version,
      models: next.models.length,
      retired: next.models.filter((model) => model.retiredAt).length,
      missing: next.models.filter((model) => !model.retiredAt && model.missing > 0).length,
      ms: now().getTime() - started.getTime(),
    })

    return true
  } finally {
    await store.release()
  }
}

/** The daily reading, while this server keeps the catalog. Returns a stop function. */
export const startModelCatalogRefresh = () =>
  startDailyRefresh({
    enabled: () => config.mexericaModelCatalog,
    refresh: () => refreshModelCatalog(),
    store: mongoModelCatalogStore(),
    failure: 'mexerica.model_catalog.refresh_failed',
  })
