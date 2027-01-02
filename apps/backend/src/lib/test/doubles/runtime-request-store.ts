import { beforeEach, mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/runtime-request-store'

import { buildDouble, makeInstaller } from '../double-registry'

import type { PreviewDecision, PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

const path = '@/lib/claude-code-preview/runtime-request-store'
const double = buildDouble(path, actual)

await mock.module('@/lib/claude-code-preview/runtime-request-store', () => double)
export const useRuntimeRequestStore = makeInstaller<typeof actual>(path)
/** Wire-contract fake; real state transitions are tested in Rust. */
export function useFakeRuntimeRequests() {
  const records = new Map<string, { wait: PreviewWait; decision: PreviewDecision | null }>()
  const holds = new Map<string, { taken: () => void; released: Promise<void> }>()
  let available = true
  let lists = 0
  const answer = async <T>(operation: string, reply: T): Promise<T> => {
    const hold = holds.get(operation)

    holds.delete(operation)
    hold?.taken()
    await hold?.released

    return reply
  }

  useRuntimeRequestStore({
    runtimeRequestStore: async (sessionId, params) => {
      if (params.operation === 'list') lists++
      if (!available) throw new Error('Runtime unavailable')
      const key = `${sessionId}:${String(params.waitId)}`
      const record = records.get(key)
      const owned = record?.wait.userId === params.userId ? record : undefined

      switch (params.operation) {
        case 'register':
          if (!record) records.set(key, { wait: params.wait as PreviewWait, decision: null })

          return { wait: records.get(key)?.wait }
        case 'list':
          return answer('list', {
            waits: [...records.values()]
              .filter(
                (r) =>
                  r.wait.sessionId === sessionId && r.wait.userId === params.userId && !r.decision,
              )
              .map((r) => r.wait),
          })
        case 'read':
          return answer('read', { wait: owned?.wait ?? null, decision: owned?.decision ?? null })
        case 'resolve':
          if (!owned || owned.decision) return { resolved: false }
          owned.decision = {
            ...(params.decision as PreviewDecision),
            kind: owned.wait.kind,
            resolvedAt: Date.now(),
          }

          return answer('resolve', { resolved: true })
        case 'expire':
          if (owned) records.delete(key)

          return { ok: true }
        default:
          throw new Error('Unexpected runtime request RPC')
      }
    },
  })
  beforeEach(() => {
    records.clear()
    holds.clear()
    available = true
    lists = 0
  })

  return {
    records,
    /** How many times the open requests were asked for. */
    lists: () => lists,
    /** Keeps the next reply in flight: what it says is fixed once `taken`, and it lands on `release`. */
    hold: (operation: 'list' | 'read' | 'resolve') => {
      const taken = Promise.withResolvers<void>()
      const released = Promise.withResolvers<void>()

      holds.set(operation, { taken: taken.resolve, released: released.promise })

      return { taken: taken.promise, release: released.resolve }
    },
    disconnect: () => {
      available = false
    },
    reconnect: () => {
      available = true
    },
    restart: () => {
      records.clear()
    },
  }
}
