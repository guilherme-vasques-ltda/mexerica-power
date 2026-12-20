// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'

import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_STORAGE_KEY,
  installChunkPreloadRecovery,
  isChunkLoadError,
  resetChunkReloadGuardForTests,
  tryChunkReload,
} from './chunkReload.ts'

import type { ChunkReloadStorage } from './chunkReload.ts'

function createMemoryStorage(initial: Record<string, string> = {}): ChunkReloadStorage & {
  data: Map<string, string>
} {
  const data = new Map(Object.entries(initial))

  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

beforeEach(() => {
  resetChunkReloadGuardForTests()
})

describe('isChunkLoadError', () => {
  test('recognizes Vite, browser dynamic import, CSS preload, and webpack-style chunk errors', () => {
    const chunkNamed = new Error('Something went wrong')

    chunkNamed.name = 'ChunkLoadError'
    assert.equal(isChunkLoadError(chunkNamed), true)

    assert.equal(
      isChunkLoadError(
        new TypeError('Failed to fetch dynamically imported module: https://app/assets/chunk.js'),
      ),
      true,
    )
    assert.equal(
      isChunkLoadError(new Error('error loading dynamically imported module: ./Workspace.js')),
      true,
    )
    assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true)
    assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/style.css')), true)
    assert.equal(isChunkLoadError(new Error('Loading chunk 123 failed.')), true)
    assert.equal(isChunkLoadError(new Error('Loading CSS chunk foo-bar failed.')), true)
    assert.equal(
      isChunkLoadError(
        new Error('Wrapper failure', {
          cause: new TypeError('Failed to fetch dynamically imported module: /chunk.js'),
        }),
      ),
      true,
    )
  })

  test('rejects normal network errors, syntax errors, and non-error inputs', () => {
    assert.equal(isChunkLoadError(new TypeError('Failed to fetch')), false)
    assert.equal(isChunkLoadError(new Error('Network error')), false)
    assert.equal(isChunkLoadError(new SyntaxError('Unexpected token <')), false)
    assert.equal(isChunkLoadError(null), false)
    assert.equal(isChunkLoadError(undefined), false)
    assert.equal(isChunkLoadError({}), false)
  })
})

describe('tryChunkReload', () => {
  test('records timestamp and reloads once, then enforces 60-minute cooldown', () => {
    const storage = createMemoryStorage()
    let reloads = 0
    const reload = () => {
      reloads += 1
    }

    assert.equal(tryChunkReload({ now: () => 1_000_000, storage, reload }), true)
    assert.equal(reloads, 1)
    assert.equal(storage.data.get(CHUNK_RELOAD_STORAGE_KEY), '1000000')

    // Second attempt in the same page load is blocked by in-memory guard even with different time.
    assert.equal(
      tryChunkReload({ now: () => 1_000_000 + CHUNK_RELOAD_COOLDOWN_MS + 1, storage, reload }),
      false,
    )
    assert.equal(reloads, 1)

    // Simulate a fresh page load after reload: cooldown in sessionStorage blocks another reload.
    resetChunkReloadGuardForTests()
    assert.equal(
      tryChunkReload({ now: () => 1_000_000 + CHUNK_RELOAD_COOLDOWN_MS - 1, storage, reload }),
      false,
    )
    assert.equal(reloads, 1)

    // After cooldown expires, a fresh load can reload again and updates timestamp.
    const afterCooldown = 1_000_000 + CHUNK_RELOAD_COOLDOWN_MS

    assert.equal(tryChunkReload({ now: () => afterCooldown, storage, reload }), true)
    assert.equal(reloads, 2)
    assert.equal(storage.data.get(CHUNK_RELOAD_STORAGE_KEY), String(afterCooldown))
  })

  test('recovers cleanly from corrupted timestamp or backwards clock skew', () => {
    let reloads = 0
    const reload = () => {
      reloads += 1
    }

    const corrupted = createMemoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: 'not-a-number' })

    assert.equal(tryChunkReload({ now: () => 50_000, storage: corrupted, reload }), true)
    assert.equal(reloads, 1)
    assert.equal(corrupted.data.get(CHUNK_RELOAD_STORAGE_KEY), '50000')

    resetChunkReloadGuardForTests()
    const skewed = createMemoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: '999999999' })

    assert.equal(tryChunkReload({ now: () => 50_000, storage: skewed, reload }), true)
    assert.equal(reloads, 2)
    assert.equal(skewed.data.get(CHUNK_RELOAD_STORAGE_KEY), '50000')
  })

  test('never reloads when sessionStorage is missing or throws (anti-loop guarantee)', () => {
    let reloads = 0
    const reload = () => {
      reloads += 1
    }

    assert.equal(tryChunkReload({ storage: null, reload }), false)

    const throwingRead: ChunkReloadStorage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        /* unused because getItem throws */
      },
    }

    assert.equal(tryChunkReload({ storage: throwingRead, reload }), false)

    const throwingWrite: ChunkReloadStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }

    assert.equal(tryChunkReload({ storage: throwingWrite, reload }), false)
    assert.equal(reloads, 0)
  })

  test('fires reload only once when called concurrently in the same tick', () => {
    const storage = createMemoryStorage()
    let reloads = 0
    const reload = () => {
      reloads += 1
    }

    const first = tryChunkReload({ now: () => 10_000, storage, reload })
    const second = tryChunkReload({ now: () => 10_000, storage, reload })

    assert.equal(first, true)
    assert.equal(second, false)
    assert.equal(reloads, 1)
  })
})

describe('installChunkPreloadRecovery', () => {
  test('prevents default and reloads outside cooldown, propagates inside cooldown, and cleans up', () => {
    const listeners = new Map<string, Set<(event: Event) => void>>()
    const target = {
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener !== 'function') return
        const set = listeners.get(type) ?? new Set()

        set.add(listener)
        listeners.set(type, set)
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener !== 'function') return
        listeners.get(type)?.delete(listener)
      },
    }
    const storage = createMemoryStorage()
    let reloads = 0
    const dispose = installChunkPreloadRecovery(target, {
      now: () => 200_000,
      storage,
      reload: () => {
        reloads += 1
      },
    })

    const dispatchPreloadError = () => {
      let prevented = false
      const event = {
        preventDefault: () => {
          prevented = true
        },
      } as unknown as Event

      for (const listener of listeners.get('vite:preloadError') ?? []) listener(event)

      return prevented
    }

    assert.equal(dispatchPreloadError(), true)
    assert.equal(reloads, 1)

    // Second event inside cooldown / in-flight does not preventDefault so ErrorBoundary catches it.
    assert.equal(dispatchPreloadError(), false)
    assert.equal(reloads, 1)

    dispose()
    resetChunkReloadGuardForTests()
    assert.equal(dispatchPreloadError(), false)
    assert.equal(reloads, 1)
  })
})
