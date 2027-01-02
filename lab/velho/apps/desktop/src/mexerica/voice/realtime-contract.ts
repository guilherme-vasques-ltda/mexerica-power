import { VOICE_PROVIDERS } from './contract.ts'
import { RELAY_PROVIDERS, SILENCE_CHOICES } from './relay-contract.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

/** What the person may pick for a live call with one provider, as the server lists it. */
export type RealtimeOptions = {
  provider: VoiceProvider
  models: string[]
  defaultModel: string
  voices: string[]
  defaultVoice: string
}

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

/** The providers this app can place a live call with; the main process opens no other. */
export const LIVE_CALL_PROVIDERS = RELAY_PROVIDERS

/**
 * The providers this person can call now: carried by the server's relay, placed by this app and
 * with a key that works. A server without the relay offers none, so no call button shows.
 */
export function liveCallProviders(
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
): VoiceProvider[] {
  return (voice?.relay?.providers ?? []).filter(
    (provider) =>
      LIVE_CALL_PROVIDERS.includes(provider) &&
      keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
}

/**
 * Why a live call cannot start yet: the server does not offer it, the saved keys are not read
 * yet (never taken as "no key"), or no saved key fits it.
 */
export function liveCallBlocker(
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
): 'off' | 'keys-unread' | 'key' | null {
  if (!voice?.relay?.providers.some((provider) => LIVE_CALL_PROVIDERS.includes(provider)))
    return 'off'
  if (!keys) return 'keys-unread'

  return liveCallProviders(voice, keys).length > 0 ? null : 'key'
}

/** The person's live call picks on this computer, per account. */
export type LiveCallPicks = {
  provider?: VoiceProvider
  model?: string
  voice?: string
  silenceSeconds?: number
}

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
      silenceSeconds: SILENCE_CHOICES.find((choice) => choice === saved.silenceSeconds),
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

/** The silence the person picked while the server still offers it; else the server's default. */
export const pickedSilence = (choices: readonly number[] | undefined, picks: LiveCallPicks) =>
  picks.silenceSeconds !== undefined && choices?.includes(picks.silenceSeconds)
    ? picks.silenceSeconds
    : undefined

/** The model and voice to ask for: the saved ones while the provider still lists them. */
export function pickedChoice(options: RealtimeOptions | undefined, picks: LiveCallPicks) {
  if (!options) return { model: picks.model, voice: picks.voice }

  return {
    model: picks.model && options.models.includes(picks.model) ? picks.model : options.defaultModel,
    voice: picks.voice && options.voices.includes(picks.voice) ? picks.voice : options.defaultVoice,
  }
}

/** The cached live call options of an account; a saved or removed key reads them all again. */
export const liveCallOptionsRoot = (voiceRoot: readonly unknown[]) =>
  [...voiceRoot, 'live-call-options'] as const

/** One provider's options for the key saved now: a key saved again, even while an earlier read is
 * still out, is checked at another time and reads its own list. */
export const liveCallOptionsKey = (
  voiceRoot: readonly unknown[],
  provider?: VoiceProvider,
  keyCheckedAt?: string,
) => [...liveCallOptionsRoot(voiceRoot), provider, keyCheckedAt] as const

/** When the person's working key for this provider was last saved or checked. */
export const liveCallKeyRevision = (keys: VoiceKey[] | undefined, provider?: VoiceProvider) =>
  keys?.find((key) => key.provider === provider && key.status === 'ok')?.checkedAt
