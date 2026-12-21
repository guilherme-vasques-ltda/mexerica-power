import { sky } from './copy.ts'
import { sameLiveConfig } from './live-preferences.ts'

import type { VoiceConnectionOffer } from '../../../../../packages/skyberga/src/v1.4.ts'
import type { HudLiveSettings } from './hud-shell-hooks.ts'
import type { LiveCommand, LiveConfig, SkybergaLiveFeed } from './live-bridge.ts'
import type { Dispatch, SetStateAction } from 'react'

/** Why Live cannot be turned on yet, said with a way to Settings. */
export type LiveSetup = 'config' | 'consent' | 'voiceConnection' | 'expiredOffer'

type Scope = { sessionId: string; generation: number }

/** A question about one config. With the saved Voice connection it waits for main's offer. */
export type ConfigAsked = {
  place: string
  config: LiveConfig
  restart?: 'startLive' | 'unmuteMic'
  /** Undefined while main prepares it, null when there is none to accept. */
  offer?: VoiceConnectionOffer | null
  expired?: boolean
}

export type Asked = ConfigAsked | { place: string; setup: LiveSetup }

const usesVoiceConnection = (config: LiveConfig | null | undefined) =>
  config?.credentialSource === 'voice_connection'

/** Settings allow Live with the saved Voice connection only while the server says it is there. */
export function voiceConnectionReady(settings: HudLiveSettings) {
  return !usesVoiceConnection(settings.config) || settings.voiceConnection === 'available'
}

/** A refusal of the saved Voice connection points to Voice settings, never to a key. */
export function voiceConnectionRefusal(config: LiveConfig | null | undefined, code: string) {
  if (!usesVoiceConnection(config) || code !== 'live_policy_denied') return null

  return {
    code,
    title: sky('I could not use your saved Voice connection.'),
    lines: [sky('Check the OpenAI connection in Settings › Voice.')],
    settings: true,
  }
}

/** The setup notice an open question shows when its offer is gone or never came. */
export function voiceConnectionSetup(kept: Asked | null): LiveSetup | undefined {
  if (!kept || !('config' in kept) || kept.offer !== null) return undefined

  return kept.expired ? 'expiredOffer' : 'voiceConnection'
}

/**
 * Asks main for a one-call offer for the saved Voice connection. Only the question still open
 * takes the answer: a late one for a closed or replaced question is dropped.
 */
export function prepareOffer(
  next: Asked,
  scope: Scope | null,
  feed: SkybergaLiveFeed | undefined,
  now: () => number,
  setAsked: Dispatch<SetStateAction<Asked | null>>,
) {
  setAsked(next)
  if (!scope || !('config' in next) || !usesVoiceConnection(next.config)) return
  const prepare = feed?.prepareVoiceConnection

  if (!prepare) {
    setAsked({ ...next, offer: null })

    return
  }
  void prepare({ sessionId: scope.sessionId, generation: scope.generation }).then((offer) =>
    setAsked((current) => {
      if (current !== next) return current
      if (offer && offer.expiresAt <= now()) return { ...next, offer: null, expired: true }

      return { ...next, offer }
    }),
  )
}

type Ask<C = LiveCommand> = C extends unknown ? Omit<C, keyof Scope> : never

/**
 * Answers yes to the open question for one call: the command to send, or null when there is
 * none. An offer that expired before the click turns the question into "start again".
 */
export function answerOffer(
  kept: Asked | null,
  now: () => number,
  setAsked: Dispatch<SetStateAction<Asked | null>>,
): Ask | null {
  if (!kept || !('config' in kept) || !kept.offer) return null
  const { offer, config } = kept

  if (offer.expiresAt <= now()) {
    setAsked({ ...kept, offer: null, expired: true })

    return null
  }
  setAsked(null)
  const voiceConnectionConsent = { offerId: offer.offerId, payer: offer.payer }

  return kept.restart === 'unmuteMic'
    ? { type: 'unmuteMic', voiceConnectionConsent }
    : { type: 'startLive', config, voiceConnectionConsent }
}

/** What was asked stands only where it was asked, with Settings still saying the same. */
function stands(asked: Asked, place: string, settings: HudLiveSettings | null): boolean {
  if (asked.place !== place || settings === null) return false
  if ('config' in asked)
    return (
      settings.consent &&
      voiceConnectionReady(settings) &&
      sameLiveConfig(asked.config, settings.config)
    )
  if (asked.setup === 'voiceConnection') return !voiceConnectionReady(settings)

  return asked.setup === 'config' ? !settings.config : !settings.consent
}

/** What was asked, while it still stands: only with Live off, and where it was asked. */
export function keptOf(
  asked: Asked | null,
  off: boolean,
  paused: boolean,
  place: string,
  settings: HudLiveSettings | null,
) {
  if (!asked || !stands(asked, place, settings)) return null

  return ('config' in asked && asked.restart ? paused : off) ? asked : null
}

export const configOf = (kept: Asked | null) => (kept && 'config' in kept ? kept.config : null)
export const setupOf = (kept: Asked | null) => (kept && 'setup' in kept ? kept.setup : null)

/** The question to open when the Live button is pressed with Live off. */
export function askFor(place: string, settings: HudLiveSettings): Asked {
  if (!settings.config) return { place, setup: 'config' }
  if (!voiceConnectionReady(settings)) return { place, setup: 'voiceConnection' }

  return settings.consent ? { place, config: settings.config } : { place, setup: 'consent' }
}
