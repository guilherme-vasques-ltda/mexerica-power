import type { CatalogState } from './catalog'
import type { ModelCatalogStore } from './store'

/** The stored model catalog in memory, for tests. */
export function memoryModelCatalogStore(
  state: CatalogState | null = null,
): ModelCatalogStore & { state: CatalogState | null; leaseUntil: Date | null } {
  return {
    state,
    leaseUntil: null,
    read() {
      return Promise.resolve(this.state)
    },
    save(next) {
      if ((this.state?.version ?? 0) !== next.version - 1) return Promise.resolve(false)
      this.state = next

      return Promise.resolve(true)
    },
    claim(now, until) {
      if (this.leaseUntil && this.leaseUntil > now) return Promise.resolve(false)
      this.leaseUntil = until

      return Promise.resolve(true)
    },
    release() {
      this.leaseUntil = null

      return Promise.resolve()
    },
  }
}
