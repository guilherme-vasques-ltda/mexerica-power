// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  LIVE_CAP_DEFAULT_CENTS,
  LIVE_CAP_MAX_CENTS,
  LIVE_CAP_STEP_CENTS,
  liveCost,
  liveRate,
} from '../../../../../../packages/skyberga/src/v1.4.ts'

import { createDuplexUsage, duplexReserve } from './duplex-usage.ts'

import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { DuplexUsage } from './duplex-usage.ts'

/**
 * Time on the air and the estimated spend of one Skyberga session, across every stream it had.
 * A stream counts from the moment it is on the air until it closes, at its own rate.
 */
const TICK_MS = 1000

type Trip = 'cost_cap' | 'usage_unavailable' | null

export function createLiveMeter(now: () => number, capCents?: () => number | undefined) {
  let timer: ReturnType<typeof setInterval> | undefined
  let liveMs = 0
  let spentMicroUsd = 0
  /** What the person allowed over the cap of Settings, for this session and until they change it. */
  let extra = { over: 0, cents: 0 }
  let airing: {
    config: LiveConfig
    since: number
    duplex?: ReturnType<typeof createDuplexUsage>
  } | null = null
  const elapsed = () => (airing ? Math.max(0, now() - airing.since) : 0)
  const spent = () => {
    if (!airing) return spentMicroUsd
    const { config, duplex } = airing
    const estimate = elapsed()

    return (
      spentMicroUsd +
      (duplex?.cost(estimate, (ms) => liveCost(config, ms)) ?? liveCost(config, estimate))
    )
  }
  const cap = () => {
    const over = capCents?.() ?? LIVE_CAP_DEFAULT_CENTS

    if (over !== extra.over) extra = { over, cents: 0 }

    return Math.min(over + extra.cents, LIVE_CAP_MAX_CENTS) * 10_000
  }
  const reached = (config?: LiveConfig) =>
    spent() +
      (config?.provider === 'gemini_duplex' ? duplexReserve(liveRate(config), TICK_MS) : 0) >=
    cap()
  const trip = (): Trip => {
    if (reached(airing?.config)) return 'cost_cap'
    if (airing?.duplex?.expired(now())) return 'usage_unavailable'

    return null
  }

  return {
    air(config: LiveConfig, tick: (reason: Trip) => void) {
      clearInterval(timer)
      const since = now()

      airing = {
        config,
        since,
        ...(config.provider === 'gemini_duplex' && { duplex: createDuplexUsage(since) }),
      }
      timer = setInterval(() => tick(trip()), TICK_MS)
      timer.unref()
    },
    duplexUsage(usage: DuplexUsage, final: boolean) {
      airing?.duplex?.update(usage, final, now())

      return final ? null : trip()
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
      extra.cents = 0
    },
    /** One yes, one step: a repeated click still names the old cap and is refused. */
    raise(shownMicroUsd: number) {
      if (
        shownMicroUsd !== cap() ||
        cap() + LIVE_CAP_STEP_CENTS * 10_000 > LIVE_CAP_MAX_CENTS * 10_000
      )
        return false
      extra.cents += LIVE_CAP_STEP_CENTS

      return true
    },
    reached,
    metrics: () => ({
      liveMs: Math.floor(liveMs + elapsed()),
      spentMicroUsd: spent(),
      capMicroUsd: cap(),
    }),
  }
}
