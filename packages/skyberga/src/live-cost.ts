import type { LiveConfig, LiveProvider } from './live.ts'

// What a Live session costs is the provider's bill, on the person's account. The app only
// estimates it, from the provider's list price per minute of an open session, and rounds up:
// an estimate that runs high ends a session early, never late.

/** The cap per session when the person picked none, in cents. */
export const LIVE_CAP_DEFAULT_CENTS = 100
export const LIVE_CAP_MIN_CENTS = 10
export const LIVE_CAP_MAX_CENTS = 2000
/** Share of the cap from which the panel warns. */
export const LIVE_CAP_WARN = 0.8

export const isLiveCapCents = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= LIVE_CAP_MIN_CENTS &&
  value <= LIVE_CAP_MAX_CENTS

/** Millionths of a dollar per minute of open session, for each kind of media sent. */
export const LIVE_RATES: Record<LiveProvider, { voice: number; screen: number; both: number }> = {
  // Billed per token: audio in, frames at 1 per second and the spoken answer, at their highest.
  gemini_live: { voice: 23_000, screen: 15_000, both: 38_000 },
  // Billed per minute of session: voice, plus video while the screen goes.
  openai_realtime: { voice: 50_000, screen: 70_000, both: 70_000 },
}

export function liveRate(config: Pick<LiveConfig, 'provider' | 'voiceEnabled' | 'videoEnabled'>) {
  const rate = LIVE_RATES[config.provider]

  if (config.voiceEnabled && config.videoEnabled) return rate.both

  return config.videoEnabled ? rate.screen : rate.voice
}

/** The estimated cost of `ms` of open session, in millionths of a dollar, rounded up. */
export function liveCost(
  config: Pick<LiveConfig, 'provider' | 'voiceEnabled' | 'videoEnabled'>,
  ms: number,
) {
  return Math.ceil((liveRate(config) * Math.max(0, ms)) / 60_000)
}
