// The writes this computer already ran, by the idempotency key the server gives each one. The same
// key again gets the first answer, never a second write. A write whose helper never answered may
// or may not have been saved: it answers `unconfirmed`, now and for every repeat of its key.

import { failure } from './protocol.ts'

import type { DeviceAppsResult, HelperRequest } from './protocol.ts'

const KEEP_MS = 24 * 60 * 60 * 1000
const MAX_KEYS = 1000
const UNCONFIRMED = 'whether this change was saved could not be confirmed; it was not run again'

type Entry =
  | { at: number; state: 'running' }
  | { at: number; state: 'unknown' }
  | { at: number; state: 'done'; result: DeviceAppsResult }

export type WriteLedger = {
  run: (
    id: string,
    request: HelperRequest,
    execute: (request: HelperRequest) => Promise<DeviceAppsResult>,
  ) => Promise<DeviceAppsResult>
}

/** What a repeat of an answered key gets: the same answer, under its own call id. */
function replay(id: string, result: DeviceAppsResult): DeviceAppsResult {
  if (!result.ok) return { ...result, id }
  const data = typeof result.data === 'object' && result.data !== null ? result.data : {}

  return { ...result, id, data: { ...data, repeated: true } }
}

export function createWriteLedger(now: () => number = Date.now): WriteLedger {
  const entries = new Map<string, Entry>()
  /** Drops what is past its day, then the oldest answered keys; an unknown outcome stays its day. */
  const prune = () => {
    for (const [key, entry] of entries) {
      const expired = now() - entry.at > KEEP_MS

      if (
        entry.state !== 'running' &&
        (expired || (entry.state === 'done' && entries.size > MAX_KEYS))
      )
        entries.delete(key)
    }
  }

  return {
    run: async (id, request, execute) => {
      const key = request.args.idempotencyKey

      if (typeof key !== 'string') return execute(request)
      const { idempotencyKey: _key, ...args } = request.args
      const seen = entries.get(key)

      if (seen?.state === 'running') return failure(id, 'busy', 'this change is still running')
      if (seen?.state === 'unknown') return failure(id, 'unconfirmed', UNCONFIRMED)
      if (seen?.state === 'done') return replay(id, seen.result)
      prune()
      entries.set(key, { at: now(), state: 'running' })
      let result: DeviceAppsResult

      try {
        result = await execute({ ...request, args })
      } catch {
        result = failure(id, 'unconfirmed', UNCONFIRMED)
      }
      if (!result.ok && result.error.code === 'busy') entries.delete(key)
      else if (!result.ok && result.error.code === 'unconfirmed')
        entries.set(key, { at: now(), state: 'unknown' })
      else entries.set(key, { at: now(), state: 'done', result })

      return result
    },
  }
}
