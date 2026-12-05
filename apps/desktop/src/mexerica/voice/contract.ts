export const VOICE_PROVIDERS = ['openai', 'google', 'xai'] as const
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number]
export const VOICE_ENGINES = ['speech', 'realtime'] as const
export type VoiceEngine = (typeof VOICE_ENGINES)[number]

/** What the server offers. Null means voice is hidden and dictation stays as it is. */
export type VoiceCapabilities = {
  version: 1
  call: VoiceEngine[]
  keys: VoiceProvider[]
  realtime: VoiceProvider[]
  tts: VoiceProvider[]
  stt: VoiceProvider[]
  limits: { maxCallSeconds: number; silenceSeconds: number }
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
    await res.body?.cancel().catch(() => undefined)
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
      await reader.cancel().catch(() => undefined)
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
  return voice?.keys.length ? [] : saved
}

/**
 * Seeing or removing one's own saved voice keys is an account action: it carries no AI sharing
 * notice, so the server never refuses it for consent. Every other voice route carries it.
 */
export function isVoiceKeyOwnerRequest(method: string, path: string): boolean {
  if (method === 'GET') return path === '/mexerica-voice/keys'

  return (
    method === 'DELETE' &&
    VOICE_PROVIDERS.some((provider) => path === `/mexerica-voice/keys/${provider}`)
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

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Whether a voice key or text read aloud may go to this server: only over HTTPS, or to this
 * computer itself. Anything else would send them in the clear.
 */
export function voiceOriginIsSafe(api: string): boolean {
  try {
    const url = new URL(api)

    return (
      url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
    )
  } catch {
    return false
  }
}

/** On a server that is not safe for voice, the offer stays only to say why: nothing can be used. */
export function offerForOrigin(
  api: string,
  offer: VoiceCapabilities | null,
): VoiceCapabilities | null {
  if (!offer || voiceOriginIsSafe(api)) return offer

  return { ...offer, call: [], keys: [], realtime: [], tts: [], stt: [], insecureServer: true }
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

  return {
    version: 1,
    call: known(VOICE_ENGINES, voice.call),
    keys: known(VOICE_PROVIDERS, voice.keys),
    realtime: known(VOICE_PROVIDERS, voice.realtime),
    tts: known(VOICE_PROVIDERS, voice.tts),
    stt: known(VOICE_PROVIDERS, voice.stt),
    limits: { maxCallSeconds, silenceSeconds },
  }
}

/** Each list the offer carries, when present, is a list of names: a malformed one confirms nothing. */
function listsAreWhole(body: unknown): boolean {
  const voice = (body as { voice?: Record<string, unknown> } | null)?.voice
  const whole = (list: unknown) =>
    list === undefined || (Array.isArray(list) && list.every((name) => typeof name === 'string'))

  return ['call', 'keys', 'realtime', 'tts', 'stt'].every((field) => whole(voice?.[field]))
}

/**
 * The capabilities answer read by its HTTP status first: 404 is a server that predates voice and
 * 403 a sign-in that cannot use it from here, whatever the body says (a proxy may send HTML).
 * Both leave voice hidden; any other failure is an error worth retrying.
 */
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

export type VoiceKey = {
  provider: VoiceProvider
  last4: string
  status: 'ok' | 'invalid'
  checkedAt: string
}

const isProvider = (value: unknown): value is VoiceProvider =>
  VOICE_PROVIDERS.includes(value as VoiceProvider)

function voiceKey(value: unknown): VoiceKey | null {
  const entry = value as Partial<Record<keyof VoiceKey, unknown>> | null

  if (
    !entry ||
    !isProvider(entry.provider) ||
    typeof entry.last4 !== 'string' ||
    entry.last4.length > 4 ||
    (entry.status !== 'ok' && entry.status !== 'invalid') ||
    typeof entry.checkedAt !== 'string'
  ) {
    return null
  }

  return {
    provider: entry.provider,
    last4: entry.last4,
    status: entry.status,
    checkedAt: entry.checkedAt,
  }
}

/**
 * The saved keys as the server shows them. A provider this app does not know is left out; a broken
 * entry for one it knows fails the whole list, so a saved key never shows as "no key".
 */
export function parseVoiceKeys(value: unknown): VoiceKey[] {
  const keys = (value as { keys?: unknown } | null)?.keys

  // A broken answer is an error, never "no key": the person could replace a key they have.
  if (!Array.isArray(keys)) throw new Error('Unexpected voice keys answer')

  return keys.flatMap((entry) => {
    const provider = (entry as { provider?: unknown } | null)?.provider

    if (typeof provider !== 'string' || !provider) throw new Error('Unexpected voice keys answer')
    if (!isProvider(provider)) return []
    const key = voiceKey(entry)

    if (!key) throw new Error('Unexpected voice keys answer')

    return [key]
  })
}

export function parseVoiceKey(value: unknown): VoiceKey {
  const key = voiceKey((value as { key?: unknown } | null)?.key)

  if (!key) throw new Error('Unexpected voice key answer')

  return key
}

/** The text of a recording as the server gives it; anything else is not its answer. */
export function parseTranscript(value: unknown): { text: string; language: string | null } | null {
  const answer = value as { text?: unknown; language?: unknown } | null

  if (typeof answer?.text !== 'string') return null

  return {
    text: answer.text,
    language: typeof answer.language === 'string' && answer.language ? answer.language : null,
  }
}
