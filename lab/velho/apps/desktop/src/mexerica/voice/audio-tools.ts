import { AUDIO_TOOLS, knownOf, parseAudioToolsOffer as parseOffer } from './audio-tools-offer.ts'
import { VOICE_PROVIDERS } from './contract.ts'

import type { AudioTool, AudioToolsOffer as Offer } from './audio-tools-offer.ts'
import type { VoiceProvider } from './contract.ts'

export { AUDIO_TOOLS }
export type { AudioTool }

/** Every Bot of the person but those left out, or only the Bots named. */
export type AudioBots = { mode: 'all'; except: string[] } | { mode: 'some'; ids: string[] }

export type AudioToolsChoice = {
  enabled: boolean
  tools: AudioTool[]
  /** Whether the usage guide goes with the tools. */
  skill: boolean
  bots: AudioBots
}

export type AudioToolsOffer = Offer<VoiceProvider>

/** One Bot's switch per service: whether the service is on and whether this Bot is let in. */
export type BotAudioTools = Partial<Record<VoiceProvider, { enabled: boolean; allowed: boolean }>>

/** How a service's card reads: no key yet, switched off, or in use. */
export type AudioServiceState = 'connect' | 'off' | 'on'

export const AUDIO_CHOICE_OFF: AudioToolsChoice = {
  enabled: false,
  tools: [...AUDIO_TOOLS],
  skill: true,
  bots: { mode: 'some', ids: [] },
}

const ids = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((id) => typeof id === 'string' && id.length > 0)
    ? [...new Set(value as string[])]
    : null

export const parseAudioToolsOffer = (value: unknown) => parseOffer(value, VOICE_PROVIDERS)

/** A choice from the server; anything this app cannot read is off, so nothing is let in by guess. */
export function parseAudioChoice(value: unknown): AudioToolsChoice {
  const sent = ((value as { choice?: unknown } | null)?.choice ?? {}) as Record<string, unknown>
  const bots = (sent.bots ?? {}) as Record<string, unknown>
  const named = ids(bots.mode === 'all' ? bots.except : bots.ids)

  if (typeof sent.enabled !== 'boolean' || typeof sent.skill !== 'boolean' || !named)
    return AUDIO_CHOICE_OFF
  if (bots.mode !== 'all' && bots.mode !== 'some') return AUDIO_CHOICE_OFF

  return {
    enabled: sent.enabled,
    tools: knownOf(AUDIO_TOOLS, sent.tools),
    skill: sent.skill,
    bots: bots.mode === 'all' ? { mode: 'all', except: named } : { mode: 'some', ids: named },
  }
}

export function parseBotAudioTools(value: unknown): BotAudioTools | null {
  const services = (value as { services?: unknown } | null)?.services

  if (!services || typeof services !== 'object') return null
  const read: BotAudioTools = {}

  for (const provider of VOICE_PROVIDERS) {
    const entry = (services as Record<string, unknown>)[provider] as
      Record<string, unknown> | undefined

    if (typeof entry?.enabled === 'boolean' && typeof entry.allowed === 'boolean')
      read[provider] = { enabled: entry.enabled, allowed: entry.allowed }
  }

  return read
}

export function audioServiceState(choice: AudioToolsChoice, hasKey: boolean): AudioServiceState {
  if (!hasKey) return 'connect'

  return choice.enabled ? 'on' : 'off'
}

/** The tools the server offers, in its order, as chosen. */
export const chosenTools = (offer: AudioToolsOffer, choice: AudioToolsChoice) =>
  offer.tools.filter((tool) => choice.tools.includes(tool))

export const withTool = (choice: AudioToolsChoice, tool: AudioTool, on: boolean) => ({
  ...choice,
  tools: on
    ? AUDIO_TOOLS.filter((known) => known === tool || choice.tools.includes(known))
    : choice.tools.filter((known) => known !== tool),
})

/** Switching between all and some starts each from no Bot named. */
export const withMode = (choice: AudioToolsChoice, mode: AudioBots['mode']): AudioToolsChoice => ({
  ...choice,
  bots: mode === 'all' ? { mode: 'all', except: [] } : { mode: 'some', ids: [] },
})

/** One Bot picked or dropped among some; the Bots of other teams stay as they were. */
export function withPicked(
  choice: AudioToolsChoice,
  botId: string,
  picked: boolean,
): AudioToolsChoice {
  if (choice.bots.mode !== 'some') return choice
  const rest = choice.bots.ids.filter((id) => id !== botId)

  return { ...choice, bots: { mode: 'some', ids: picked ? [...rest, botId] : rest } }
}
