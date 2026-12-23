// The transcription queue's loop: every few seconds it claims what is due, at most two at once
// and one per owner, so a slow computer never keeps the others waiting.
import { workJob } from './worker'

import type { WorkerDeps } from './worker-deps'

/** Above the bridge's own upload deadline, so a lease never ends during an upload. */
const LEASE_MS = 8 * 60_000
/** The bridge sends at most two media at once. */
const PARALLEL = 2
const TICK_MS = 2_000
/** A database that has not answered by then is asked again; a record it took late waits its lease. */
const CLAIM_MS = 60_000
/** How often holds left by a stopped server are looked for, in ticks. */
const SWEEP_TICKS = 150

/** Polls the queue every few seconds, at most two records at once; returns its stop. */
export function startTranscriptionWorker(deps: WorkerDeps, claimMs = CLAIM_MS): () => void {
  const state = {
    asking: false,
    owners: new Set<string>(),
    running: 0,
    stopped: false,
    ticks: 0,
  }
  const tick = async (onlyCancelled: boolean) => {
    while (!state.stopped && state.running < PARALLEL) {
      const job = await withDeadline(
        deps.queue.claim((deps.now ?? (() => new Date()))(), LEASE_MS, {
          onlyCancelled,
          skipOwners: [...state.owners],
        }),
        claimMs,
      ).catch(() => {
        deps.log?.('transcription.claim_failed')

        return null
      })

      if (!job) return
      state.running++
      state.owners.add(job.ownerId)
      void workJob(deps, job)
        .catch(() => undefined)
        .finally(() => {
          state.running--
          state.owners.delete(job.ownerId)
        })
    }
  }
  const timer = setInterval(() => {
    const settings = deps.settings()

    // Without upload hosts nothing can be sent: records wait, and only cancelled ones end.
    // A round still asking a slow database is not joined by another, or both take one owner.
    if (settings.enabled && !state.asking) {
      state.asking = true
      void tick(settings.uploadHosts.length === 0).finally(() => {
        state.asking = false
      })
    }
    if (settings.enabled && state.ticks++ % SWEEP_TICKS === 0) {
      void deps.usage
        .releaseStale((deps.now ?? (() => new Date()))())
        .catch(() => deps.log?.('transcription.usage_sweep_failed'))
    }
  }, TICK_MS)

  timer.unref?.()

  return () => {
    state.stopped = true
    clearInterval(timer)
  }
}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('late')), ms)
  })

  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}
