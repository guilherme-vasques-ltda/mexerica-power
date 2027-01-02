import { sky } from './copy.ts'
import { sameLiveConfig } from './live-preferences.ts'

import type { HudLiveSettings } from './hud-shell-hooks.ts'
import type { LiveCommand, LiveConfig, SkybergaLiveFeed } from './live-bridge.ts'

/** Why Live cannot be turned on yet, said with a way to Settings. */
export type LiveSetup = 'config' | 'consent' | 'voiceConnection' | 'expiredOffer'

type Scope = { sessionId: string; generation: number }

/** A start with the saved Voice connection, while main prepares the offer it needs. */
export type ConfigAsked = {
  place: string
  config: LiveConfig
  restart?: 'startLive' | 'unmuteMic'
  /** Null when there is none to use. */
  offer?: null
  expired?: boolean
}

export type Asked = ConfigAsked | { place: string; setup: LiveSetup }

export const usesVoiceConnection = (config: LiveConfig | null | undefined) =>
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

/** The setup notice shown when the offer is gone or never came. */
export function voiceConnectionSetup(kept: Asked | null): LiveSetup | undefined {
  if (!kept || !('config' in kept) || kept.offer !== null) return undefined

  return kept.expired ? 'expiredOffer' : 'voiceConnection'
}

type Ask<C = LiveCommand> = C extends unknown ? Omit<C, keyof Scope> : never

/**
 * Asks main for a one-call offer for the saved Voice connection and starts the call with it: the
 * click that got here is the person's yes. A late offer, for a start that was canceled or that
 * Settings no longer allows, is dropped.
 */
export function prepareOffer(
  next: ConfigAsked,
  scope: Scope,
  feed: SkybergaLiveFeed,
  options: {
    now: () => number
    open: () => boolean
    settle: (asked: Asked | null) => void
    start: (command: Ask) => void
  },
) {
  const prepare = feed.prepareVoiceConnection

  if (!prepare) return options.settle({ ...next, offer: null })
  void prepare({ sessionId: scope.sessionId, generation: scope.generation }).then((offer) => {
    if (!options.open()) return
    if (!offer) return options.settle({ ...next, offer: null })
    if (offer.expiresAt <= options.now())
      return options.settle({ ...next, offer: null, expired: true })
    const voiceConnectionConsent = { offerId: offer.offerId, payer: offer.payer }

    options.settle(null)
    options.start(
      next.restart === 'unmuteMic'
        ? { type: 'unmuteMic', voiceConnectionConsent }
        : { type: 'startLive', config: next.config, voiceConnectionConsent },
    )
  })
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

export const setupOf = (kept: Asked | null) => (kept && 'setup' in kept ? kept.setup : null)

/** What the Live button starts with Live off, or what is still missing. */
export function askFor(place: string, settings: HudLiveSettings): Asked {
  if (!settings.config) return { place, setup: 'config' }
  if (!voiceConnectionReady(settings)) return { place, setup: 'voiceConnection' }

  return settings.consent ? { place, config: settings.config } : { place, setup: 'consent' }
}
