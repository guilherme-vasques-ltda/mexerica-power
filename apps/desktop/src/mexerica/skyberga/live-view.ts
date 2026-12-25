// What the panel says about Live mode, drawn from one Live snapshot and nothing else. The
// microphone and the screen are shown as live only when a snapshot main sent, and this page
// could read, says so.
import {
  formatAired,
  formatUsd as formatMicroUsd,
  LIVE_CAP_MAX_CENTS,
  LIVE_CAP_STEP_CENTS,
  LIVE_CAP_WARN,
  LIVE_PAUSE_ERRORS,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import { skyLanguage } from './copy.ts'
import {
  LIVE_CAP_MARGIN_COPY,
  LIVE_CREDENTIAL_COPY,
  LIVE_DUPLEX_DROP_COPY,
  LIVE_PAUSE_COPY,
  LIVE_PROVIDER_COPY,
} from './live-copy.ts'

import type {
  LiveConfig,
  LiveError,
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
  pause: {
    reason: LivePauseReason
    title: string
    line: string
    /** The other way on, when it can go on from here and not only from Settings. */
    more: string | null
    actions: LiveAction[]
    /** What the session going on puts back on the air. */
    comesBack: 'mic' | 'screen' | 'both' | null
  } | null
  /** Time on the air and the estimated spend of the session, while something is on the air. */
  meter: { line: string; near: boolean } | null
  /** The cap that one yes can raise, and by how much. Null at the highest cap there is. */
  raise: { capMicroUsd: number; more: string } | null
}

/** What the session going on puts back on the air, and how to keep it off. */
export const COMES_BACK = {
  both: 'The microphone and the screen come back together with Skyberga. End Live to keep them off.',
  mic: 'The microphone comes back together with Skyberga. End Live to keep it off.',
  screen: 'The screen comes back together with Skyberga. End Live to keep it off.',
} as const

const PAUSE_ECHOES = new Set<string>(Object.values(LIVE_PAUSE_ERRORS))

/**
 * A start a pause stopped answers with that pause's error. While the pause notice shows, or once
 * the stream runs again, that error says nothing new, so only the pause notice speaks.
 */
export function echoesLivePause(
  code: LiveError,
  view: LiveView,
  config: LiveConfig | null,
): boolean {
  if (view.pause)
    return (
      code === (LIVE_PAUSE_ERRORS[view.pause.reason] ?? 'live_policy_denied') ||
      (view.pause.reason === 'provider_disconnected' && code === `${config?.provider}_disconnected`)
    )

  return PAUSE_ECHOES.has(code) && (view.phase === 'listening' || view.phase === 'speaking')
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
  raise: null,
}

/** Dollars from millionths, in the app's language. */
export const formatUsd = (microUsd: number, language: string = skyLanguage()) =>
  formatMicroUsd(microUsd, language)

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

function raiseOf({ capMicroUsd }: LiveSnapshot['broadcast']): LiveView['raise'] {
  const step = LIVE_CAP_STEP_CENTS * 10_000

  return capMicroUsd && capMicroUsd + step <= LIVE_CAP_MAX_CENTS * 10_000
    ? { capMicroUsd, more: formatUsd(step) }
    : null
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
/** A cost pause short of the cap is the safety margin, not the cap itself; Duplex drops agree with its name. */
function pauseCopy({
  pausedReason,
  provider,
  spentMicroUsd,
  capMicroUsd,
}: LiveSnapshot['broadcast']) {
  if (!pausedReason) return null
  if (pausedReason === 'provider_disconnected' && provider === 'gemini_duplex')
    return LIVE_DUPLEX_DROP_COPY
  if (pausedReason === 'cost_cap' && spentMicroUsd !== undefined && capMicroUsd !== undefined)
    if (spentMicroUsd < capMicroUsd) return LIVE_CAP_MARGIN_COPY

  return LIVE_PAUSE_COPY[pausedReason]
}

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
  const copy = pauseCopy(broadcast)
  const cap = formatUsd(broadcast.capMicroUsd ?? 0)
  const spent = formatUsd(broadcast.spentMicroUsd ?? 0)
  const raise = raiseOf(broadcast)
  /** Stopped at the cap, and one yes takes it further without going to Settings. */
  const here = broadcast.pausedReason === 'cost_cap' && raise ? { more: raise.more } : null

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
    raise,
    pause:
      copy && broadcast.pausedReason
        ? {
            reason: broadcast.pausedReason,
            title: say(copy.title, { provider, cap, spent }),
            line: say(
              config.credentialSource === 'voice_connection' &&
                broadcast.pausedReason === 'consent_revoked'
                ? 'Live no longer has permission to use your Voice connection.'
                : copy.line,
              { provider, cap, spent },
            ),
            more: here ? say('Or allow {more} more, for this session only.', here) : null,
            actions: here ? ['raiseCap', ...copy.actions] : copy.actions,
            comesBack: broadcast.comesBack ?? null,
          }
        : null,
  }
}

/** What turning Live on will send, and to whom, said before the click that does it. */
export function liveQuestion(config: LiveConfig, say: Say): string {
  if (config.credentialSource === 'voice_connection')
    return [
      say('Only audio goes directly between this Mac and OpenAI. Your screen is not shared.'),
      say('Billed to: the OpenAI account linked to this Voice connection.'),
      say('If permission is lost, this Mac ends the call.'),
    ].join(' ')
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
