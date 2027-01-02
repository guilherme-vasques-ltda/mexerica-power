import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { mongoLease } from '../daily-refresh'

import type { CatalogState } from './catalog'

/**
 * The public model catalog as this server last read it, in a collection of its own: nothing here
 * touches what a computer or connection reports. Only the daily refresh writes.
 */
export type ModelCatalogStore = {
  read(): Promise<CatalogState | null>
  /** Keeps `next` unless another instance already kept a reading of its own. */
  save(next: CatalogState): Promise<boolean>
  claim(now: Date, until: Date): Promise<boolean>
  release(): Promise<void>
}

type CatalogDoc = { _id: string; leaseUntil?: Date } & Partial<CatalogState>

const catalog = () => db().collection<CatalogDoc>('mexerica_model_catalog')

export function mongoModelCatalogStore(): ModelCatalogStore {
  return {
    async read() {
      const doc = await catalog().findOne({ _id: 'models' })

      if (!doc?.models || !doc.readAt || !doc.version || !doc.lists) return null

      return { version: doc.version, readAt: doc.readAt, lists: doc.lists, models: doc.models }
    },
    async save(next) {
      if (next.version > 1) {
        const { matchedCount } = await catalog().replaceOne(
          { _id: 'models', version: next.version - 1 },
          next,
          { ignoreUndefined: true },
        )

        return matchedCount === 1
      }
      try {
        await catalog().insertOne({ _id: 'models', ...next }, { ignoreUndefined: true })

        return true
      } catch (error) {
        if (isDuplicateKey(error)) return false
        throw error
      }
    },
    ...mongoLease(catalog),
  }
}
