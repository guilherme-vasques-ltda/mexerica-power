// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveAudioFacts,
  LiveConfig,
  LiveError,
  LivePauseReason,
  LiveSnapshot,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'

export type Scope = Pick<SkybergaGrant, 'sessionId' | 'generation'>
export const sameScope = (a: Scope | null, b: Scope | null) =>
  a !== null && b !== null && a.sessionId === b.sessionId && a.generation === b.generation

export function makeLiveSnapshot(
  scope: Scope,
  revision: number,
  config: LiveConfig | null,
  flags: { connecting: boolean; muted: boolean; speaking: boolean; pause: LivePauseReason | null },
  metrics: {
    framesSent: number
    lastBargeInMs: number
    liveMs?: number
    spentMicroUsd?: number
    capMicroUsd?: number
  },
): LiveSnapshot {
  const { connecting, muted, speaking, pause } = flags
  const off = { active: false, speaking: false, micLive: false, screenLive: false }
  const provider = config?.provider ?? null
  const listening = {
    active: true,
    micLive: config?.voiceEnabled === true && !muted,
    screenLive: config?.videoEnabled === true,
  }
  const broadcast = !config
    ? { ...off, state: 'live_off', pausedReason: null }
    : pause
      ? { ...off, state: 'live_paused', pausedReason: pause }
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

const pauseErrors: Partial<Record<LivePauseReason, LiveError>> = {
  protected_app: 'live_protected_app',
  secure_input: 'live_secure_input',
  consent_revoked: 'live_consent_revoked',
  window_lost: 'live_screen_unavailable',
  cost_cap: 'live_cost_cap',
  usage_unavailable: 'live_usage_unavailable',
}

export const pauseError = (reason: LivePauseReason | null): LiveError =>
  (reason && pauseErrors[reason]) || 'live_policy_denied'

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
