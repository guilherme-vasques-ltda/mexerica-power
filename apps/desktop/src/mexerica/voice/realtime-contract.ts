import { VOICE_PROVIDERS } from './contract.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

/** What the person may pick for a live call with one provider, as the server lists it. */
export type RealtimeOptions = {
  provider: VoiceProvider
  models: string[]
  defaultModel: string
  voices: string[]
  defaultVoice: string
}

export type RealtimeLimits = { maxCallSeconds: number; silenceSeconds: number }

/** What the window gets back for a call: the provider's answer, never the credential. */
export type RealtimeConnection = {
  answerSdp: string
  model: string
  voice: string
  limits: RealtimeLimits
}

export type RealtimeChoice = { model?: string; voice?: string }

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/u
const ids = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && ID.test(entry))
    : []

export function parseRealtimeOptions(value: unknown): RealtimeOptions {
  const options = (value as { options?: Record<string, unknown> } | null)?.options
  const provider = VOICE_PROVIDERS.find((entry) => entry === options?.provider)
  const models = ids(options?.models)
  const voices = ids(options?.voices)

  if (!provider || models.length === 0 || voices.length === 0) {
    throw new Error('Unexpected live call options')
  }
  const pick = (list: string[], wanted: unknown) =>
    typeof wanted === 'string' && list.includes(wanted) ? wanted : (list[0] ?? '')

  return {
    provider,
    models,
    defaultModel: pick(models, options?.defaultModel),
    voices,
    defaultVoice: pick(voices, options?.defaultVoice),
  }
}

const seconds = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback

/** The call credential as the server sends it; read only in the main process. */
export function parseRealtimeSession(value: unknown): {
  /** The provider the credential is for, when the server says it. */
  provider?: VoiceProvider
  secret: string
  model: string
  voice: string
  transport: 'webrtc'
  limits: RealtimeLimits
} {
  const session = (value as { session?: Record<string, unknown> } | null)?.session
  const secret = session?.secret
  const model = session?.model
  const voice = session?.voice
  const limits = session?.limits as Record<string, unknown> | undefined

  if (
    typeof secret !== 'string' ||
    !/^[\x21-\x7e]{8,2000}$/u.test(secret) ||
    typeof model !== 'string' ||
    !ID.test(model) ||
    typeof voice !== 'string' ||
    !ID.test(voice) ||
    session?.transport !== 'webrtc'
  ) {
    throw new Error('Unexpected live call answer')
  }

  return {
    provider: VOICE_PROVIDERS.find((entry) => entry === session.provider),
    secret,
    model,
    voice,
    transport: 'webrtc',
    limits: {
      maxCallSeconds: seconds(limits?.maxCallSeconds, 1800),
      silenceSeconds: seconds(limits?.silenceSeconds, 60),
    },
  }
}

/** The biggest session description either side sends; real ones are a few kilobytes. */
export const SDP_MAX_CHARS = 64 * 1024

export const isSdp = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= SDP_MAX_CHARS && value.startsWith('v=0')

/** The providers this app can place a live call with; the main process opens no other. */
export const LIVE_CALL_PROVIDERS: readonly VoiceProvider[] = ['openai']

/**
 * The providers this person can call now: offered by the server, placed by this app and with a
 * key that works. A provider the server offers but this app cannot call is never shown.
 */
export function liveCallProviders(
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
): VoiceProvider[] {
  if (!voice?.call.includes('realtime')) return []

  return voice.realtime.filter(
    (provider) =>
      LIVE_CALL_PROVIDERS.includes(provider) &&
      keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
}

/** The person's live call picks on this computer, per account. */
export type LiveCallPicks = { provider?: VoiceProvider; model?: string; voice?: string }

const PICKS = 'mexerica.voice.liveCall'

export function savedLiveCallPicks(userId: string | undefined): LiveCallPicks {
  if (!userId || typeof localStorage === 'undefined') return {}
  try {
    const saved = JSON.parse(localStorage.getItem(`${PICKS}.${userId}`) ?? '{}') as Record<
      string,
      unknown
    >

    return {
      provider: VOICE_PROVIDERS.find((provider) => provider === saved.provider),
      model: typeof saved.model === 'string' && ID.test(saved.model) ? saved.model : undefined,
      voice: typeof saved.voice === 'string' && ID.test(saved.voice) ? saved.voice : undefined,
    }
  } catch {
    return {}
  }
}

export function saveLiveCallPicks(userId: string, picks: LiveCallPicks) {
  if (userId) localStorage.setItem(`${PICKS}.${userId}`, JSON.stringify(picks))
}

/** The provider to call: the saved one while it still works, else the first that does. */
export function pickedProvider(
  providers: VoiceProvider[],
  picks: LiveCallPicks,
): VoiceProvider | undefined {
  return picks.provider && providers.includes(picks.provider) ? picks.provider : providers[0]
}

/** The model and voice to ask for: the saved ones while the provider still lists them. */
export function pickedChoice(options: RealtimeOptions | undefined, picks: LiveCallPicks) {
  if (!options) return { model: picks.model, voice: picks.voice }

  return {
    model: picks.model && options.models.includes(picks.model) ? picks.model : options.defaultModel,
    voice: picks.voice && options.voices.includes(picks.voice) ? picks.voice : options.defaultVoice,
  }
}
