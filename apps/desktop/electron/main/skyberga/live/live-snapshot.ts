// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveSnapshot, LIVE_PAUSE_ERRORS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveAudioFacts,
  LiveConfig,
  LiveError,
  LivePauseReason,
  LiveSnapshot,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveNow } from '../../../../../../packages/skyberga/src/bar.ts'

export type Scope = Pick<SkybergaGrant, 'sessionId' | 'generation'>
export const sameScope = (a: Scope | null, b: Scope | null) =>
  a !== null && b !== null && a.sessionId === b.sessionId && a.generation === b.generation

export function makeLiveSnapshot(
  scope: Scope,
  revision: number,
  config: LiveConfig | null,
  flags: {
    connecting: boolean
    muted: boolean
    speaking: boolean
    pause: LivePauseReason | null
    comesBack?: boolean
  },
  metrics: {
    framesSent: number
    lastBargeInMs: number
    liveMs?: number
    spentMicroUsd?: number
    capMicroUsd?: number
  },
): LiveSnapshot {
  const { connecting, muted, speaking, pause, comesBack = false } = flags
  const off = { active: false, speaking: false, micLive: false, screenLive: false }
  const provider = config?.provider ?? null
  const mic = config?.voiceEnabled === true && !muted
  const video = config?.videoEnabled === true
  const back = comesBack && (mic && video ? 'both' : mic ? 'mic' : video && 'screen')
  const listening = {
    active: true,
    micLive: mic,
    screenLive: video,
  }
  const broadcast = !config
    ? { ...off, state: 'live_off', pausedReason: null }
    : pause
      ? { ...off, state: 'live_paused', pausedReason: pause, ...(back && { comesBack: back }) }
      : connecting
        ? { ...off, state: 'live_connecting', pausedReason: null }
        : {
            ...listening,
            state: speaking ? 'live_speaking' : 'live_listening',
            speaking,
            pausedReason: null,
          }
  const value = {
    sessionId: scope.sessionId,
    generation: scope.generation,
    revision,
    updatedAt: Date.now(),
    config,
    broadcast: { ...broadcast, provider, ...metrics },
  }

  if (!isLiveSnapshot(value)) throw new TypeError('Invalid Skyberga Live snapshot')

  return value
}

export function liveMediaFacts(scope: Scope, config: LiveConfig): LiveAudioFacts {
  return {
    sessionId: scope.sessionId,
    generation: scope.generation,
    provider: config.provider,
    credentialSource: config.credentialSource,
    consent: true,
    capture: { systemForbidden: false, userForbidden: false, secureInput: false, tapActive: true },
  }
}

/** What the icon in the app says of Live, and nothing of what was said. */
export function liveNow({ broadcast }: LiveSnapshot): LiveNow | null {
  if (broadcast.state === 'live_speaking') return 'speaking'
  if (broadcast.state === 'live_listening') return broadcast.micLive ? 'listening' : null

  return broadcast.state === 'live_paused' && broadcast.pausedReason !== 'user_interrupted'
    ? 'needs'
    : null
}

export const pauseError = (reason: LivePauseReason | null): LiveError =>
  (reason && LIVE_PAUSE_ERRORS[reason]) || 'live_policy_denied'

/** Why a start failed: its pause, its own provider dropping, or a session that moved on. */
export const startError = (
  current: boolean,
  reason: LivePauseReason | null,
  config: LiveConfig,
): LiveError =>
  !current
    ? 'live_stale_generation'
    : reason === 'provider_disconnected'
      ? `${config.provider}_disconnected`
      : pauseError(reason)
