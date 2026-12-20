// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LIVE_CAP_DEFAULT_CENTS, liveCost } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'

/**
 * Time on the air and the estimated spend of one Skyberga session, across every stream it had.
 * A stream counts from the moment it is on the air until it closes, at its own rate.
 */
const TICK_MS = 1000

export function createLiveMeter(now: () => number, capCents?: () => number | undefined) {
  let timer: ReturnType<typeof setInterval> | undefined
  let liveMs = 0
  let spentMicroUsd = 0
  let airing: { config: LiveConfig; since: number } | null = null
  const elapsed = () => (airing ? Math.max(0, now() - airing.since) : 0)
  const spent = () => spentMicroUsd + (airing ? liveCost(airing.config, elapsed()) : 0)
  const cap = () => (capCents?.() ?? LIVE_CAP_DEFAULT_CENTS) * 10_000

  return {
    /** On the air from now; `tick` runs each second with whether the cap was reached. */
    air(config: LiveConfig, tick: (reached: boolean) => void) {
      clearInterval(timer)
      airing = { config, since: now() }
      timer = setInterval(() => tick(spent() >= cap()), TICK_MS)
      timer.unref()
    },
    land() {
      clearInterval(timer)
      if (!airing) return
      spentMicroUsd = spent()
      liveMs += elapsed()
      airing = null
    },
    reset() {
      clearInterval(timer)
      airing = null
      liveMs = 0
      spentMicroUsd = 0
    },
    reached: () => spent() >= cap(),
    metrics: () => ({
      liveMs: Math.floor(liveMs + elapsed()),
      spentMicroUsd: spent(),
      capMicroUsd: cap(),
    }),
  }
}
