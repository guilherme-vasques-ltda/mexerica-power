// What the panel says about Live mode, drawn from one Live snapshot and nothing else. The
// microphone and the screen are shown as live only when a snapshot main sent, and this page
// could read, says so.
import { LIVE_CAP_WARN } from '../../../../../packages/skyberga/src/v1.4.ts'

import { skyLanguage } from './copy.ts'
import { LIVE_CREDENTIAL_COPY, LIVE_PAUSE_COPY, LIVE_PROVIDER_COPY } from './live-copy.ts'

import type {
  LiveConfig,
  LivePauseReason,
  LiveSnapshot,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type { SkyKey } from './copy.ts'
import type { Say } from './describe.ts'
import type { LiveAction } from './live-copy.ts'

export {
  LIVE_CREDENTIAL_COPY,
  LIVE_ERROR_COPY,
  LIVE_PAUSE_COPY,
  LIVE_PROVIDER_COPY,
  liveErrorFor,
} from './live-copy.ts'
export type { LiveAction } from './live-copy.ts'

export type LivePhase = 'off' | 'connecting' | 'listening' | 'speaking' | 'paused' | 'unknown'

export type LiveMedium = {
  kind: 'mic' | 'screen'
  /** `live` only when the snapshot says that medium is being sent right now. */
  state: 'live' | 'off_air' | 'paused'
  label: string
}

export type LiveView = {
  phase: LivePhase
  /** "Gemini Live · Mexerica Cloud": the provider and the credential the person chose. */
  origin: string | null
  provider: string | null
  /** The media the config allows, each as it is now. Empty when Live is off or unknown. */
  media: LiveMedium[]
  /** What the microphone button would do now, or null when there is nothing to mute. */
  micButton: 'mute' | 'unmute' | null
  canInterrupt: boolean
  pause: { reason: LivePauseReason; title: string; line: string; actions: LiveAction[] } | null
  /** Time on the air and the estimated spend of the session, while something is on the air. */
  meter: { line: string; near: boolean } | null
}

const PHASES = {
  live_off: 'off',
  live_connecting: 'connecting',
  live_listening: 'listening',
  live_speaking: 'speaking',
  live_paused: 'paused',
} as const
const MIC: Record<LiveMedium['state'], SkyKey> = {
  live: 'Microphone live',
  off_air: 'Microphone off air',
  paused: 'Microphone paused',
}
const SCREEN: Record<LiveMedium['state'], SkyKey> = {
  live: 'Screen live',
  off_air: 'Screen off air',
  paused: 'Screen paused',
}
const NOTHING: LiveView = {
  phase: 'off',
  origin: null,
  provider: null,
  media: [],
  micButton: null,
  canInterrupt: false,
  pause: null,
  meter: null,
}

/** Dollars from millionths, in the app's language, with cents. */
export function formatUsd(microUsd: number, language: string = skyLanguage()) {
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(microUsd / 1_000_000)
}

/** Minutes and seconds, or hours too after the first hour. */
export function formatAired(ms: number) {
  const total = Math.floor(ms / 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const rest = pad(Math.floor((total % 3600) / 60)) + ':' + pad(total % 60)

  return hours > 0 ? String(hours) + ':' + rest : rest
}

function meterOf(broadcast: LiveSnapshot['broadcast'], say: Say): LiveView['meter'] {
  const { liveMs, spentMicroUsd, capMicroUsd } = broadcast

  if (liveMs === undefined || spentMicroUsd === undefined || !capMicroUsd) return null

  return {
    line: say('{time} · about {spent} of {cap}', {
      time: formatAired(liveMs),
      spent: formatUsd(spentMicroUsd),
      cap: formatUsd(capMicroUsd),
    }),
    near: spentMicroUsd >= capMicroUsd * LIVE_CAP_WARN,
  }
}

const micButton = (live: boolean) => (live ? 'mute' : 'unmute')

/** The words for what goes live under a config: the microphone, the screen, or both. */
export function liveMediaWords(config: Pick<LiveConfig, 'voiceEnabled' | 'videoEnabled'>): SkyKey {
  if (config.voiceEnabled && config.videoEnabled) return 'microphone and screen'

  return config.voiceEnabled ? 'microphone only' : 'screen only'
}

/**
 * The view of Live mode. With `unknown`, main said something about Live this page could not
 * read: nothing is shown as live and nothing as safely off, only that it is not known.
 */
export function liveView(snapshot: LiveSnapshot | null, unknown: boolean, say: Say): LiveView {
  if (unknown) return { ...NOTHING, phase: 'unknown' }
  if (!snapshot?.config) return NOTHING
  const { config, broadcast } = snapshot
  const phase = PHASES[broadcast.state]

  if (phase === 'off') return NOTHING
  const provider = say(LIVE_PROVIDER_COPY[config.provider].name)
  const paused = phase === 'paused' || phase === 'connecting'
  const medium = (kind: LiveMedium['kind'], live: boolean): LiveMedium => {
    const state = live ? 'live' : 'off_air'
    const shown = phase === 'paused' ? 'paused' : state

    return { kind, state: shown, label: say((kind === 'mic' ? MIC : SCREEN)[shown]) }
  }
  const copy = broadcast.pausedReason ? LIVE_PAUSE_COPY[broadcast.pausedReason] : null
  const cap = formatUsd(broadcast.capMicroUsd ?? 0)

  return {
    phase,
    provider,
    origin: say('{provider} · {source}', {
      provider,
      source: say(LIVE_CREDENTIAL_COPY[config.credentialSource].name),
    }),
    // While it connects nothing is on the air, and nothing is said to be.
    media:
      phase === 'connecting'
        ? []
        : [
            ...(config.voiceEnabled ? [medium('mic', broadcast.micLive)] : []),
            ...(config.videoEnabled ? [medium('screen', broadcast.screenLive)] : []),
          ],
    micButton: paused || !config.voiceEnabled ? null : micButton(broadcast.micLive),
    canInterrupt: phase === 'speaking',
    meter: phase === 'listening' || phase === 'speaking' ? meterOf(broadcast, say) : null,
    pause:
      copy && broadcast.pausedReason
        ? {
            reason: broadcast.pausedReason,
            title: say(copy.title, { provider, cap }),
            line: say(copy.line, { provider, cap }),
            actions: copy.actions,
          }
        : null,
  }
}

/** What turning Live on will send, and to whom, said before the click that does it. */
export function liveQuestion(config: LiveConfig, say: Say): string {
  const names = {
    provider: say(LIVE_PROVIDER_COPY[config.provider].name),
    source: say(LIVE_CREDENTIAL_COPY[config.credentialSource].via),
  }

  if (config.voiceEnabled && config.videoEnabled)
    return say(
      'Your microphone and your screen go live to {provider}, {source}, until you stop.',
      names,
    )

  return say(
    config.voiceEnabled
      ? 'Your microphone goes live to {provider}, {source}, until you stop.'
      : 'Your screen goes live to {provider}, {source}, until you stop.',
    names,
  )
}
