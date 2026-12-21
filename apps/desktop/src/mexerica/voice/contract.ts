import { VOICE_PROVIDERS } from '../../../shared/mexerica/voice/providers.ts'
import { parseReserveOffer } from '../../../shared/mexerica/voice/voice-reserve.ts'

import { parseAudioToolsOffer } from './audio-tools-offer.ts'
import { parseBotVoiceAreas } from './bot-voice-area-offer.ts'
import { parseDictationOffer } from './dictation-offer.ts'
import {
  availableVoiceKeyProviders,
  parseVoiceModelCatalog,
  VOICE_KEY_PROVIDERS,
} from '../../../shared/mexerica/voice/model-catalog.ts'
import { parseRelayOffer } from './relay-contract.ts'
import { parseSavedKey, parseSavedKeys } from './saved-keys.ts'
import { voiceOriginIsSafe } from './voice-origin.ts'

import type { VoiceProvider } from '../../../shared/mexerica/voice/providers.ts'
import type { VoiceReserve } from '../../../shared/mexerica/voice/voice-reserve.ts'
import type { AudioToolsOffer } from './audio-tools-offer.ts'
import type { BotVoiceAreasOffer } from './bot-voice-area-offer.ts'
import type { DictationOffer } from './dictation-offer.ts'
import type {
  VoiceKeyProvider,
  VoiceModelCatalog,
} from '../../../shared/mexerica/voice/model-catalog.ts'
import type { RelayOffer } from './relay-contract.ts'
import type { SavedKey } from './saved-keys.ts'

export { MUSE_TERMS_VERSION, parseMuseTerms } from './dictation-offer.ts'
export type { SpeechToText } from './dictation-offer.ts'
export { VOICE_PROVIDERS }
export { availableVoiceKeyProviders }
export { voiceOriginIsSafe }
export type { VoiceProvider }
export const VOICE_ENGINES = ['speech', 'realtime'] as const
export type VoiceEngine = (typeof VOICE_ENGINES)[number]

/** The audio and video transcription routes, beside voice and sharing its key vault. */
export const TRANSCRIPTION_PATH = '/agent/mexerica-transcription'

/** What the server offers. Null means voice is hidden and dictation stays as it is. */
export type VoiceCapabilities = {
  version: 1
  call: VoiceEngine[]
  keys: VoiceProvider[]
  realtime: VoiceProvider[]
  tts: VoiceProvider[]
  stt: VoiceProvider[]
  speechVoices: VoiceProvider[]
  limits: { maxCallSeconds: number; silenceSeconds: number }
  /** Live calls the server carries; without it this app shows no call button. */
  relay?: RelayOffer
  /** The Voice screen in blocks; without it, from an older server or one that turned it off, the
   * earlier screen shows. */
  settingsV2?: true
  /** Each Bot's own voice, under /voice/bots; without it no voice per Bot shows. */
  botVoice?: 1
  botVoiceAreas?: BotVoiceAreasOffer
  reserve?: VoiceReserve
  /** Audio tools for Bots, under /audio-tools; without it the block stays "coming soon". */
  audioTools?: AudioToolsOffer<VoiceProvider>
  /** Dictation providers added later; without it only \`stt\` dictates. */
  dictation?: DictationOffer
  dictationHints?: 1
  modelCatalog?: VoiceModelCatalog
  /** The month's use and approximate cost, under /cost; without it no cost shows. */
  cost?: 1
  /** Set by this app, never by the server: the server is on plain HTTP, so voice is off here. */
  insecureServer?: true
}

/** The most audio one read-aloud answer may carry, the same 32 MiB the server allows. */
export const VOICE_SPEECH_MAX_BYTES = 32 * 1024 * 1024
/** Any other voice answer is a small JSON object. */
export const VOICE_ANSWER_MAX_BYTES = 256 * 1024

export class VoiceAnswerTooLarge extends Error {
  constructor() {
    super('The voice answer was too large')
  }
}

/** Reads an answer up to `max` bytes and stops there: a declared or actual size above it is refused. */
export async function readUpTo(res: Response, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(res.headers.get('content-length') ?? '')

  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {})
    throw new VoiceAnswerTooLarge()
  }
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      throw new VoiceAnswerTooLarge()
    }
    parts.push(value)
  }
  const whole = new Uint8Array(size)
  let at = 0

  for (const part of parts) {
    whole.set(part, at)
    at += part.byteLength
  }

  return whole
}

/** A small JSON answer, read up to its limit; anything else, too large or broken, is null. */
export async function readJsonUpTo(res: Response): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await readUpTo(res, VOICE_ANSWER_MAX_BYTES)))
  } catch {
    return null
  }
}

/** The audio type of a read-aloud answer; anything that is not audio, like a JSON page, is null. */
export function speechAudioType(contentType: string | null): string | null {
  const type = contentType?.trim().toLowerCase() ?? ''

  return type.startsWith('audio/') ? type : null
}

/**
 * The saved keys shown only to be removed: where the offer has no keys to manage, because voice is
 * off, AI sharing was withdrawn or the server is on plain HTTP.
 */
export function keysOnlyToRemove(voice: VoiceCapabilities | null, saved: VoiceKey[]): VoiceKey[] {
  const offered = availableVoiceKeyProviders(voice)

  return saved.filter((key) => !offered.includes(key.provider))
}

/**
 * Seeing or removing one's own saved voice or transcription keys, or the month's transcription
 * minutes, is an account action: it carries no AI sharing notice, so the server never refuses it
 * for consent. Every other voice route carries it.
 */
export function isVoiceKeyOwnerRequest(method: string, path: string): boolean {
  if (method === 'GET')
    return [
      '/mexerica-voice/keys',
      '/mexerica-voice/keys?catalogVersion=1',
      `${TRANSCRIPTION_PATH}/keys`,
      `${TRANSCRIPTION_PATH}/usage`,
      `${TRANSCRIPTION_PATH}/preferences`,
    ].includes(path)

  return (
    method === 'DELETE' &&
    (VOICE_KEY_PROVIDERS.some((provider) => path === `/mexerica-voice/keys/${provider}`) ||
      ['mamute', 'deepgram'].some((provider) => path === `${TRANSCRIPTION_PATH}/keys/${provider}`))
  )
}

/** The code of a voice request that never reached the server, as opposed to one it refused. */
export const VOICE_OFFLINE = 'voice_offline'

/**
 * The code of an answer without a known error code: a server error (5xx) says nothing about the
 * request, so it reads like one that never got there and can be tried again.
 */
export function unknownVoiceFailure(status: number): string {
  return status >= 500 ? VOICE_OFFLINE : 'voice_unreachable'
}

/**
 * The saved keys after reading them again: a list or a refusal, like a server without voice, is an
 * answer; a read that got no answer keeps the last list and offers a retry.
 */
export function savedKeysAfterRead(
  previous: VoiceKey[],
  read: VoiceKey[] | { code: string | undefined },
): { keys: VoiceKey[]; offline: boolean } {
  if (Array.isArray(read)) return { keys: read, offline: false }

  return read.code === VOICE_OFFLINE
    ? { keys: previous, offline: true }
    : { keys: [], offline: false }
}

/** On a server that is not safe for voice, the offer stays only to say why: nothing can be used. */
export function offerForOrigin(
  api: string,
  offer: VoiceCapabilities | null,
): VoiceCapabilities | null {
  if (!offer || voiceOriginIsSafe(api)) return offer

  const none = { call: [], keys: [], realtime: [], tts: [], stt: [], speechVoices: [] }
  // A live call and the added dictation providers are dropped too: nothing is usable here.
  const {
    relay: _relay,
    dictation: _dictation,
    dictationHints: _dictationHints,
    modelCatalog: _modelCatalog,
    botVoiceAreas: _botVoiceAreas,
    reserve: _reserve,
    ...rest
  } = offer

  return { ...rest, ...none, insecureServer: true }
}

const known = <T extends string>(values: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? values.filter((entry) => value.includes(entry)) : []

const seconds = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined

/**
 * Reads the server's offer. Version 1 only; a value this app does not know is dropped, so a newer
 * server that offers more stays usable, and a shape without limits is refused, never guessed.
 */
export function parseVoiceCapabilities(value: unknown): VoiceCapabilities | null {
  const voice = (value as { voice?: unknown } | null)?.voice as
    Partial<Record<keyof VoiceCapabilities, unknown>> | undefined

  if (!voice || typeof voice !== 'object' || voice.version !== 1) return null
  const limits = voice.limits as { maxCallSeconds?: unknown; silenceSeconds?: unknown } | undefined
  const maxCallSeconds = seconds(limits?.maxCallSeconds)
  const silenceSeconds = seconds(limits?.silenceSeconds)

  if (!maxCallSeconds || !silenceSeconds) return null
  const relay = parseRelayOffer(voice.relay)
  const audioTools = parseAudioToolsOffer(voice.audioTools, VOICE_PROVIDERS)
  const dictation = parseDictationOffer(voice.dictation)
  const botVoiceAreas = parseBotVoiceAreas(voice.botVoiceAreas)
  const reserve = parseReserveOffer(voice.reserve)
  const modelCatalog = parseVoiceModelCatalog(voice.modelCatalog)

  return {
    version: 1,
    call: known(VOICE_ENGINES, voice.call),
    keys: known(VOICE_PROVIDERS, voice.keys),
    realtime: known(VOICE_PROVIDERS, voice.realtime),
    tts: known(VOICE_PROVIDERS, voice.tts),
    stt: known(VOICE_PROVIDERS, voice.stt),
    speechVoices: known(VOICE_PROVIDERS, voice.speechVoices),
    limits: { maxCallSeconds, silenceSeconds },
    ...(relay ? { relay } : {}),
    ...(voice.settingsV2 === true ? { settingsV2: true as const } : {}),
    ...(voice.botVoice === 1 ? { botVoice: 1 as const } : {}),
    ...(botVoiceAreas && { botVoiceAreas }),
    ...(reserve && { reserve }),
    ...(modelCatalog && { modelCatalog }),
    ...(audioTools ? { audioTools } : {}),
    ...(dictation ? { dictation } : {}),
    ...(voice.dictationHints === 1 ? { dictationHints: 1 as const } : {}),
    ...(voice.cost === 1 ? { cost: 1 as const } : {}),
  }
}

/** Each list the offer carries, when present, is a list of names: a malformed one confirms nothing. */
function listsAreWhole(body: unknown): boolean {
  const voice = (body as { voice?: Record<string, unknown> } | null)?.voice
  const whole = (list: unknown) =>
    list === undefined || (Array.isArray(list) && list.every((name) => typeof name === 'string'))

  const lists = ['call', 'keys', 'realtime', 'tts', 'stt', 'speechVoices']

  return lists.every((field) => whole(voice?.[field]))
}

/** Hide voice on 404 (older server) or 403 (access denied), regardless of body. Retry other errors. */
export function capabilitiesFromResponse(status: number, text: string): VoiceCapabilities | null {
  if (status === 404 || status === 403) return null
  if (status < 200 || status > 299) throw new Error(`HTTP ${String(status)}`)
  let body: unknown

  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }

  // Only two answers decide: `{}`, a server with voice off, or a valid offer. Anything else, a
  // page, a cut body, an error or an offer outside the contract, leaves it unknown.
  if (body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0)
    return null
  const offer = listsAreWhole(body) ? parseVoiceCapabilities(body) : null

  if (!offer) throw new Error('Unreadable voice offer')

  return offer
}

export type VoiceKey = SavedKey<VoiceKeyProvider>

export const parseVoiceKeys = (value: unknown) => parseSavedKeys(value, VOICE_KEY_PROVIDERS)

export const parseVoiceKey = (value: unknown) => parseSavedKey(value, VOICE_KEY_PROVIDERS)
