// The runtime pushes the requests a person still has to answer each time they change. A turn that
// hears them looks for a new card at once, instead of asking the runtime twice a second.
import { setTimeout as sleep } from 'node:timers/promises'

/** Covers a push that got lost: no card stays unseen longer. */
const SAFETY_POLL_MS = 5_000

export type PushedRequests = ReturnType<typeof pushedRequests>

export function pushedRequests(safetyMs = SAFETY_POLL_MS) {
  let known: string | undefined
  let change = new AbortController()

  return {
    /** An older runtime sends no list: nothing is known, and the turn keeps asking. */
    heard: (requests?: { waitId: string }[]) => {
      if (!requests) return
      const ids = requests
        .map(({ waitId }) => waitId)
        .sort((a, b) => a.localeCompare(b))
        .join()
      const changed = ids !== (known ?? '')

      known = ids
      if (changed) change.abort()
    },
    /** Resolves on a change, also one heard since the last wait, on `signal`, or in time. */
    next: async (pollMs: number, settled: boolean, signal: AbortSignal) => {
      const ms = settled && known !== undefined ? safetyMs : pollMs

      await sleep(ms, undefined, { signal: AbortSignal.any([change.signal, signal]) }).catch(
        () => undefined,
      )
      change = new AbortController()
    },
  }
}
