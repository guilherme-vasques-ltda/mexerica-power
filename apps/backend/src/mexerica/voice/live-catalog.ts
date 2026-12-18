import { AppError } from '@/lib/errors'

import { SPEECH_VOICES } from './speech-voices'

import type { VoiceProvider } from './capabilities'

/**
 * The live models each provider has for calls, its current one first. The account's own list wins
 * when it names any, since neither provider says which of its models speak live. Google's ids do
 * not number their versions in order, so its models keep this order.
 */
export const LIVE_MODELS: Partial<Record<VoiceProvider, readonly string[]>> = {
  openai: ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'],
  google: ['gemini-live-1', 'gemini-4-live', 'gemini-3.8-live'],
}

/** The day a live model stops answering; from then on it leaves every list. */
export const LIVE_RETIRED: Readonly<Record<string, string>> = { 'gpt-live-1': '2027-06-01' }

/**
 * The voices each provider offers for live calls; the first is the default. GPT-Live has its own;
 * Gemini Live gets the read-aloud voices, offered only where the account lists them too.
 */
export const REALTIME_VOICES: Partial<Record<VoiceProvider, readonly string[]>> = {
  openai: [
    'marin',
    'cedar',
    'alloy',
    'ash',
    'ballad',
    'coral',
    'echo',
    'sage',
    'shimmer',
    'verse',
    'pearl',
    'quartz',
    'ripple',
    'halo',
    'vesper',
    'willow',
    'stone',
    'gleam',
    'meridian',
    'bossa',
    'tempo',
    'beacon',
    'delta',
    'cinder',
    'calandria',
    'compas',
    'hornero',
    'luciernaga',
    'destello',
    'nuri',
    'juni',
    'flitz',
    'brise',
    'sillage',
    'nira',
    'harema',
    'shida',
    'noeul',
  ],
  google: SPEECH_VOICES.google.voices,
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/u
/** GPT-Live with a numbered version; the realtime families, translate and transcribe never. */
const OPENAI_LIVE_MODEL = /^gpt-live-\d+(?:\.\d+)*$/u
const SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/u

/** Whether an OpenAI model id is a GPT-Live model a call can use, its dated snapshots included. */
export const isOpenAILiveModel = (id: string) => OPENAI_LIVE_MODEL.test(id.replace(SNAPSHOT, ''))

/** Whether the id is one of the provider's live models, in a shape this build knows how to call. */
export const isLiveModel = (provider: VoiceProvider, id: string) =>
  MODEL_ID.test(id) &&
  (provider === 'openai' ? isOpenAILiveModel(id) : (LIVE_MODELS[provider] ?? []).includes(id))

export const retired = (id: string, now: Date) => {
  const day = LIVE_RETIRED[id.replace(SNAPSHOT, '')]

  return day !== undefined && now.getTime() >= Date.parse(day)
}

const versionOf = (id: string) =>
  (/\d+(?:\.\d+)*/u.exec(id.replace(SNAPSHOT, ''))?.[0] ?? '0').split('.').map(Number)

/** Newest version first; a version's plain id before its dated snapshots, the newest of those first. */
export function byVersion(a: string, b: string): number {
  const [x, y] = [versionOf(a), versionOf(b)]

  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (y[i] ?? 0) - (x[i] ?? 0)

    if (diff !== 0) return diff
  }

  return a.length - b.length || b.localeCompare(a)
}

/** The order a provider's live models are listed in: Google's as its catalog, the others by version. */
export const liveModelOrder = (provider: VoiceProvider) => {
  const known = LIVE_MODELS[provider] ?? []

  return provider === 'google'
    ? (a: string, b: string) => known.indexOf(a) - known.indexOf(b)
    : byVersion
}

/** A model the app picked: one of the provider's live models, or refused before the provider is asked. */
export function realtimeModelText(provider: VoiceProvider, value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !isLiveModel(provider, value)) {
    throw new AppError(422, 'voice_model_unavailable', 'This model is not available for live calls')
  }

  return value
}

export function realtimeVoiceText(provider: VoiceProvider, value: unknown): string {
  const voices = REALTIME_VOICES[provider] ?? []

  if (value === undefined || value === null || value === '') return voices[0] ?? ''
  if (typeof value !== 'string' || !voices.includes(value)) {
    throw new AppError(422, 'voice_voice_unavailable', 'This voice is not available')
  }

  return value
}
