import { voicePace } from '../../../shared/mexerica/voice/bot-voice-areas.ts'

import type { Pace } from '../../../shared/mexerica/voice/bot-voice-areas.ts'
import type { VoiceProvider } from './contract'

/** The providers whose live calls this app can place through the relay. */
export const RELAY_PROVIDERS: readonly VoiceProvider[] = ['openai', 'google']

/** The relay's socket protocol this app speaks (apps/backend/src/mexerica/voice/relay/protocol.ts). */
export const RELAY_PROTOCOL = 1
export const RELAY_AUDIO = 'pcm16-24k'
/** PCM16 LE mono at 24 kHz both ways; the microphone goes out in 40 ms frames. */
export const RELAY_RATE = 24_000
export const RELAY_FRAME_BYTES = 1920
export const RELAY_FRAME_MAX_BYTES = 8192
export const SILENCE_CHOICES = [30, 60, 120, 300] as const

/** Every way a call ends; a reason this app does not know yet reads as a plain end. */
export const END_REASONS = [
  'silence',
  'goodbye',
  'limit',
  'hangup',
  'dropped',
  'provider',
  'key',
  'busy',
  'protocol',
  'server',
  'consent',
  'connection',
  'lost',
] as const
export type EndReason = (typeof END_REASONS)[number]

/** Live calls the server carries, as its voice offer lists them; absent on servers before it. */
export type RelayOffer = {
  protocol: number
  providers: VoiceProvider[]
  maxCallSeconds: number
  silenceChoices: number[]
  /** The version of Google's terms a Gemini call needs accepted. */
  geminiTerms?: number
  /** The version of the choice to let a Gemini call reach the Bot; absent on servers before it. */
  geminiBot?: number
  requests?: true
}

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const positive = (value: unknown): value is number => count(value) && value > 0

/** The relay part of the offer, or nothing when this app cannot use it: another protocol or audio. */
export function parseRelayOffer(value: unknown): RelayOffer | undefined {
  const relay = value as Record<string, unknown> | null | undefined

  if (!relay || typeof relay !== 'object' || relay.protocol !== RELAY_PROTOCOL) return undefined
  if (!Array.isArray(relay.audio) || !relay.audio.includes(RELAY_AUDIO)) return undefined
  if (!positive(relay.maxCallSeconds)) return undefined
  const geminiTerms = positive(relay.geminiTerms) ? relay.geminiTerms : undefined
  // A server that does not ask for Google's terms never gets a microphone for Gemini.
  const providers = Array.isArray(relay.providers)
    ? RELAY_PROVIDERS.filter(
        (provider) =>
          (relay.providers as unknown[]).includes(provider) &&
          (provider !== 'google' || geminiTerms !== undefined),
      )
    : []

  if (providers.length === 0) return undefined
  const silenceChoices = Array.isArray(relay.silenceChoices)
    ? SILENCE_CHOICES.filter((choice) => (relay.silenceChoices as unknown[]).includes(choice))
    : []

  return {
    protocol: RELAY_PROTOCOL,
    providers,
    maxCallSeconds: relay.maxCallSeconds,
    silenceChoices,
    ...(geminiTerms === undefined ? {} : { geminiTerms }),
    ...(positive(relay.geminiBot) ? { geminiBot: relay.geminiBot } : {}),
    ...(relay.requests === 1 ? { requests: true } : {}),
  }
}

/** The version of Google's terms whose text this app shows; only this one can be accepted here. */
export const GEMINI_TERMS_VERSION = 1

/** What a Gemini call does with the server's terms: call, ask first, or ask for a newer app. */
export function geminiTermsStep(terms: { version: number; accepted: boolean }) {
  if (terms.version !== GEMINI_TERMS_VERSION) return 'upgrade'

  return terms.accepted ? 'call' : 'ask'
}

/** The version of the choice to let a Gemini call reach the Bot whose text this app shows. */
export const GEMINI_BOT_VERSION = 1

/** Whether Gemini calls may reach the person's Bot, as the server keeps it. */
export type GeminiBotChoice = { version: number; decided: boolean; allowed: boolean }

/** The window's side of that choice: read it, and answer it with the version shown and a yes or no. */
export type GeminiBotApi = {
  mexericaGeminiBot(): Promise<GeminiBotChoice>
  mexericaChooseGeminiBot(version: number, allowed: boolean): Promise<GeminiBotChoice>
}

/**
 * What a Gemini call does with that choice: ask first while the person never answered the text
 * this app shows, else call. A choice this app cannot show is never asked: the call only talks.
 */
export function geminiBotStep(choice: GeminiBotChoice): 'ask' | 'call' {
  return choice.version === GEMINI_BOT_VERSION && !choice.decided ? 'ask' : 'call'
}

export function parseGeminiBot(value: unknown): GeminiBotChoice {
  const choice = value as { version?: unknown; decided?: unknown; allowed?: unknown } | null

  if (!positive(choice?.version)) throw new Error('Unexpected Gemini Bot answer')
  const decided = choice.decided === true

  return { version: choice.version, decided, allowed: decided && choice.allowed === true }
}

/** What the window asks the main process to open. */
export type RelayCallRequest = {
  sessionId: string
  teamId?: string
  useBotSettings?: true
  provider: VoiceProvider
  model?: string
  voice?: string
  language: string
  silenceSeconds?: number
}

/** What the server sends, minus ping, which the main process answers itself. */
export type RelayEvent =
  /** `pace` comes only from a server that can change it on this call; without it none is sent. */
  | {
      type: 'ready'
      maxCallSeconds: number
      silenceSeconds?: number
      pace?: Pace
      destination?: string
    }
  | { type: 'pace'; value: Pace; applied: boolean }
  | { type: 'phase'; name: 'connecting' | 'live' }
  | { type: 'audio'; seq: number; pcm: Uint8Array }
  | { type: 'flush'; seq: number }
  | { type: 'card'; id: string; canAllowByVoice: boolean }
  | { type: 'ending'; reason: EndReason | 'other'; inSeconds: number }
  | { type: 'ending_cancelled' }
  | { type: 'ended'; reason: EndReason | 'other' }

/** A text message from the server; ping and the header of an audio frame stay in the main process. */
export type RelayControl =
  | Exclude<RelayEvent, { type: 'audio' }>
  | { type: 'audio'; seq: number }
  | { type: 'ping'; n: number }

const reasonOf = (value: unknown): EndReason | 'other' =>
  END_REASONS.find((reason) => reason === value) ?? 'other'

/**
 * One text message from the server, or nothing for one this app does not know: within protocol 1
 * the server may add messages and fields, and the app ignores what it cannot read.
 */
export function parseRelayText(text: string): RelayControl | undefined {
  let value: Record<string, unknown> | null

  try {
    value = JSON.parse(text) as Record<string, unknown> | null
  } catch {
    return undefined
  }
  if (!value || typeof value !== 'object') return undefined
  switch (value.type) {
    case 'ready': {
      const limits = value.limits as Record<string, unknown> | undefined

      const pace = voicePace(value.pace)

      if (!limits || !count(limits.maxCallSeconds)) return undefined

      return {
        type: 'ready',
        maxCallSeconds: limits.maxCallSeconds,
        ...(positive(limits.silenceSeconds) ? { silenceSeconds: limits.silenceSeconds } : {}),
        ...(pace && { pace }),
        ...(typeof value.destination === 'string' && { destination: value.destination }),
      }
    }
    case 'pace': {
      const pace = voicePace(value.value)

      return pace && { type: 'pace', value: pace, applied: value.applied === true }
    }
    case 'phase':
      return value.name === 'connecting' || value.name === 'live'
        ? { type: 'phase', name: value.name }
        : undefined
    case 'audio':
    case 'flush':
      return count(value.seq) ? { type: value.type, seq: value.seq } : undefined
    case 'ping':
      return count(value.n) ? { type: 'ping', n: value.n } : undefined
    case 'card':
      return typeof value.id === 'string' && value.id.length <= 200
        ? { type: 'card', id: value.id, canAllowByVoice: value.canAllowByVoice === true }
        : undefined
    case 'ending':
      return count(value.inSeconds)
        ? { type: 'ending', reason: reasonOf(value.reason), inSeconds: value.inSeconds }
        : undefined
    case 'ending_cancelled':
      return { type: 'ending_cancelled' }
    case 'ended':
      return { type: 'ended', reason: reasonOf(value.reason) }
    default:
      return undefined
  }
}

/** What the window sends on a call: microphone frames and the few controls the server allows. */
export type RelayAppMessage =
  | { type: 'audio'; pcm: Uint8Array }
  | { type: 'mute'; on: boolean }
  | { type: 'pace'; value: Pace }
  | { type: 'played'; seq: number; ms: number }
  | { type: 'hangup' }

/** Only the allowlisted shapes leave this app; anything else is dropped, never sent. */
export function relayWire(message: unknown): string | Uint8Array | undefined {
  const m = message as Record<string, unknown> | null

  if (!m || typeof m !== 'object') return undefined

  return m.type === 'audio' ? relayAudio(m.pcm) : relayControlText(m)
}

function relayAudio(pcm: unknown): Uint8Array | undefined {
  if (!(pcm instanceof Uint8Array)) return undefined
  const size = pcm.byteLength

  return size > 0 && size <= RELAY_FRAME_MAX_BYTES && size % 2 === 0 ? pcm : undefined
}

function relayControlText(m: Record<string, unknown>): string | undefined {
  if (m.type === 'mute' && typeof m.on === 'boolean')
    return JSON.stringify({ type: 'mute', on: m.on })
  if (m.type === 'pace' && voicePace(m.value))
    return JSON.stringify({ type: 'pace', value: m.value })
  if (m.type === 'played' && count(m.seq) && count(m.ms))
    return JSON.stringify({ type: 'played', seq: m.seq, ms: m.ms })
  if (m.type === 'hangup') return JSON.stringify({ type: 'hangup' })

  return undefined
}

/** The call the server opened: its id, once it speaks this app's protocol and audio. */
export function parseOpenedCall(value: unknown): { id: string } | undefined {
  const call = (value as { call?: Record<string, unknown> } | null)?.call

  if (!call || typeof call.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/u.test(call.id))
    return undefined
  if (call.protocol !== RELAY_PROTOCOL || call.audio !== RELAY_AUDIO) return undefined

  return { id: call.id }
}

/** Google's terms for Gemini calls, as the server answers them. */
export function parseGeminiTerms(value: unknown): { version: number; accepted: boolean } {
  const terms = value as { version?: unknown; accepted?: unknown } | null

  if (!positive(terms?.version)) throw new Error('Unexpected Gemini terms answer')

  return { version: terms.version, accepted: terms.accepted === true }
}
