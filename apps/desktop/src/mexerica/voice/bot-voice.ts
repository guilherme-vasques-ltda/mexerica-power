import { VOICE_PROVIDERS } from './contract.ts'
import { LIVE_CALL_PROVIDERS } from './realtime-contract.ts'

import type { VoiceCapabilities, VoiceProvider } from './contract.ts'

/** What reads a Bot's replies aloud: this computer's voice, by name, or a provider's voice. */
export type BotReadAloud =
  | { provider: 'device'; voice?: string }
  | { provider: VoiceProvider; model: string | null; voice: string }

export type BotLive = { enabled: boolean; provider?: VoiceProvider; model?: string; voice?: string }

/** How one Bot speaks: the account's choices, or its own. */
export type BotVoice =
  | { mode: 'default'; speaks: boolean }
  | { mode: 'custom'; speaks: boolean; readAloud: BotReadAloud; live: BotLive }

/** 'Reads aloud and takes calls', 'Reads aloud, no calls', 'No voice', worked out by the server. */
export type BotVoiceBadge = 'live' | 'read-aloud' | 'none'

export type BotVoiceView = { voice: BotVoice; badge: BotVoiceBadge }

export const BOT_VOICE_BADGES: readonly BotVoiceBadge[] = ['live', 'read-aloud', 'none']

const text = (value: unknown, max = 200) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined

const provider = (value: unknown) =>
  VOICE_PROVIDERS.includes(value as VoiceProvider) ? (value as VoiceProvider) : undefined

function readAloudOf(value: unknown): BotReadAloud | null {
  const sent = (value ?? {}) as Record<string, unknown>

  if (sent.provider === 'device') {
    const voice = text(sent.voice)

    return voice ? { provider: 'device', voice } : { provider: 'device' }
  }
  const from = provider(sent.provider)
  const voice = text(sent.voice)

  return from && voice ? { provider: from, model: text(sent.model) ?? null, voice } : null
}

function liveOf(value: unknown): BotLive | null {
  const sent = (value ?? {}) as Record<string, unknown>

  if (typeof sent.enabled !== 'boolean') return null
  if (!sent.enabled) return { enabled: false }
  const from = provider(sent.provider)

  if (!from) return null
  const model = text(sent.model)
  const voice = text(sent.voice)

  return { enabled: true, provider: from, ...(model ? { model } : {}), ...(voice ? { voice } : {}) }
}

/** A Bot voice from the server; anything this app does not know reads as the account's choice. */
export function parseBotVoice(value: unknown): BotVoice | null {
  const sent = (value ?? {}) as Record<string, unknown>

  if (typeof sent.speaks !== 'boolean') return null
  if (sent.mode !== 'custom') return { mode: 'default', speaks: sent.speaks }
  const readAloud = readAloudOf(sent.readAloud)
  const live = liveOf(sent.live)

  return readAloud && live
    ? { mode: 'custom', speaks: sent.speaks, readAloud, live }
    : { mode: 'default', speaks: sent.speaks }
}

/** One Bot's voice and badge as the server answers them; null for anything outside the contract. */
export function parseBotVoiceView(value: unknown): BotVoiceView | null {
  const sent = (value ?? {}) as Record<string, unknown>
  const voice = parseBotVoice(sent.voice)
  const badge = BOT_VOICE_BADGES.find((known) => known === sent.badge)

  return voice && badge ? { voice, badge } : null
}

/** The listing: only the Bots the server answered for, each one readable. */
export function parseBotVoiceViews(value: unknown): Record<string, BotVoiceView> {
  const bots = (value as { bots?: unknown } | null)?.bots
  const views: Record<string, BotVoiceView> = {}

  if (!bots || typeof bots !== 'object') return views
  for (const [botId, view] of Object.entries(bots)) {
    const parsed = parseBotVoiceView(view)

    if (parsed) views[botId] = parsed
  }

  return views
}

/** The providers that may answer a Bot's calls: only the ones this server offers for calls now. */
export const botCallProviders = (voice: VoiceCapabilities): VoiceProvider[] =>
  (voice.relay?.providers ?? []).filter((p) => LIVE_CALL_PROVIDERS.includes(p))

/**
 * A Bot's live conversation as the screen shows and saves it: one with a provider the server no
 * longer offers moves to the first one it does, or turns off when it offers none.
 */
export function offeredBotLive(live: BotLive, offered: readonly VoiceProvider[]): BotLive {
  if (!live.enabled || (live.provider && offered.includes(live.provider))) return live

  return offered[0] ? { enabled: true, provider: offered[0] } : { enabled: false }
}

/** Whether a Bot's replies may be read aloud: a Bot that does not speak shows no listen button. */
export const botSpeaks = (view: BotVoiceView | null | undefined) => view?.voice.speaks !== false

/** A Bot's own read-aloud voice, or null for the account's choice on this computer. */
export function botReadAloud(view: BotVoiceView | null | undefined): BotReadAloud | null {
  return view?.voice.mode === 'custom' ? view.voice.readAloud : null
}
