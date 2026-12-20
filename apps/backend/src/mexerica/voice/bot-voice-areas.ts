import { AppError } from '@/lib/errors'

import { VOICE_LIVE_PROVIDERS } from './capabilities'
import { LIVE_MODELS, realtimeModelText, realtimeVoiceText, retired } from './live-catalog'
import { SILENCE_CHOICES } from './relay/protocol'
import { sentSpeechChoice } from './speech-voices'
import { liveTuning, readTuning, voiceFields } from './voice-tuning'

import type { BotVoice } from './bot-voice'
import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { Delivery, ReadTuning } from './voice-tuning'
import type { BotTools } from '@/mexerica/transcription/bot-tools'

export type CloudRead = {
  provider: Exclude<VoiceProvider, 'meta'>
  model: string | null
  voice: string
  tuning?: ReadTuning
}
type DeviceRead = { provider: 'device'; voice?: string }
export type LiveChoice = { provider: 'openai' | 'google'; model: string; voice: string } & Delivery
type SilenceSeconds = (typeof SILENCE_CHOICES)[number]

export type AreaValues = {
  readAloud: { enabled: boolean; choice: CloudRead | DeviceRead | null }
  live: { enabled: boolean; choice: LiveChoice | null; silenceSeconds?: SilenceSeconds }
  tools: BotTools
}
export type Area = keyof AreaValues
export type SpeakingArea = Exclude<Area, 'tools'>
export type AreaView<A extends Area> = {
  value: AreaValues[A]
  revision: string
  inherited: boolean
}
export type SavedArea<A extends Area> = {
  view: AreaView<A>
  before: AreaValues[A] | null
}
export type AreaEntry<A extends Area> = {
  value: AreaValues[A] | null
  revision: string
}

export const invalidArea = () =>
  new AppError(422, 'bot_voice_invalid', 'This Bot voice setting is not valid')
export const areaConflict = () =>
  new AppError(409, 'bot_voice_conflict', 'This Bot voice setting was changed; reload it first')

export function onlyFields(raw: unknown, fields: readonly string[]) {
  const value = voiceFields(raw)

  if (Object.keys(value).some((key) => !fields.includes(key))) throw invalidArea()

  return value
}

export const areaOf = (value: string): Area => {
  if (value === 'readAloud' || value === 'live' || value === 'tools') return value
  throw new AppError(404, 'not_found', 'Bot voice area not found')
}

const enabledOf = (value: unknown): boolean => {
  if (typeof value !== 'boolean') throw invalidArea()

  return value
}

export function sentCloudRead(raw: unknown, voice: VoiceCapabilities): CloudRead {
  const fields = onlyFields(raw, ['provider', 'model', 'voice', 'tuning'])
  const { provider } = fields

  if (
    (provider !== 'google' &&
      provider !== 'xai' &&
      provider !== 'elevenlabs' &&
      provider !== 'openai') ||
    !voice.tts.includes(provider) ||
    (fields.model !== null && typeof fields.model !== 'string') ||
    typeof fields.voice !== 'string'
  )
    throw invalidArea()
  const choice = sentSpeechChoice(provider, fields)
  const tuning = readTuning(provider, choice.model, fields.tuning)

  return { provider, ...choice, ...(tuning ? { tuning } : {}) }
}

function sentReadArea(raw: unknown, voice: VoiceCapabilities): AreaValues['readAloud'] {
  const fields = onlyFields(raw, ['enabled', 'choice'])
  const enabled = enabledOf(fields.enabled)

  if (fields.choice === null) return { enabled, choice: null }
  const choice = voiceFields(fields.choice)

  if (choice.provider !== 'device') return { enabled, choice: sentCloudRead(choice, voice) }
  const { voice: name } = onlyFields(choice, ['provider', 'voice'])

  if (
    name !== undefined &&
    (typeof name !== 'string' ||
      !name.trim() ||
      name.length > 200 ||
      Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
  )
    throw invalidArea()

  return {
    enabled,
    choice: { provider: 'device', ...(typeof name === 'string' ? { voice: name } : {}) },
  }
}

function sentLiveArea(raw: unknown, voice: VoiceCapabilities, now: Date): AreaValues['live'] {
  const fields = onlyFields(raw, ['enabled', 'choice', 'silenceSeconds'])
  const enabled = enabledOf(fields.enabled)
  const seconds = SILENCE_CHOICES.find((value) => value === fields.silenceSeconds)

  if (
    fields.silenceSeconds !== undefined &&
    (!seconds || !voice.relay?.silenceChoices?.includes(seconds))
  )
    throw invalidArea()
  const common = { enabled, ...(seconds ? { silenceSeconds: seconds } : {}) }

  if (fields.choice === null) return { ...common, choice: null }
  const choice = onlyFields(fields.choice, ['provider', 'model', 'voice', 'tone', 'pace'])
  const { provider } = choice

  if (
    (provider !== 'openai' && provider !== 'google') ||
    !voice.relay?.providers.includes(provider) ||
    typeof choice.voice !== 'string' ||
    !choice.voice
  )
    throw invalidArea()
  const model = realtimeModelText(provider, choice.model)

  if (!model || retired(model, now)) throw invalidArea()

  return {
    ...common,
    choice: {
      provider,
      model,
      voice: realtimeVoiceText(provider, choice.voice),
      ...liveTuning(provider, model, choice),
    },
  }
}

export function sentArea<A extends Area>(
  area: A,
  raw: unknown,
  voice: VoiceCapabilities,
  now: Date,
): AreaValues[A] | null {
  if (raw === null) return null
  if (area === 'readAloud') return sentReadArea(raw, voice) as AreaValues[A]
  if (area === 'live') return sentLiveArea(raw, voice, now) as AreaValues[A]
  const { transcription, translation } = onlyFields(raw, ['transcription', 'translation'])

  return {
    transcription: enabledOf(transcription),
    translation: enabledOf(translation),
  } as AreaValues[A]
}

export function legacyArea<A extends SpeakingArea>(area: A, legacy?: BotVoice): AreaValues[A] {
  const enabled = legacy?.speaks ?? true
  const inherited = { enabled, choice: null }

  if (legacy?.mode !== 'custom') return inherited as AreaValues[A]
  if (area === 'readAloud') return { enabled, choice: legacy.readAloud } as AreaValues[A]
  const { live } = legacy
  const { provider } = live

  if (
    !live.enabled ||
    (provider !== 'openai' && provider !== 'google') ||
    !VOICE_LIVE_PROVIDERS.includes(provider)
  )
    return { enabled: false, choice: null } as AreaValues[A]
  const model = live.model ?? LIVE_MODELS[provider]?.[0]
  const voice = live.voice ?? realtimeVoiceText(provider, undefined)

  return { enabled, choice: model ? { provider, model, voice } : null } as AreaValues[A]
}

export function areaBotId(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw invalidArea()

  return value
}

export function areaRevision(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 128) throw invalidArea()

  return value
}

const resultCodes = new Set([
  'not_found',
  'bot_voice_conflict',
  'bot_voice_invalid',
  'voice_choice_invalid',
  'voice_key_missing',
  'account_deletion_pending',
  'voice_reserve_invalid',
  'voice_reserve_notice_required',
])

export function areaErrorCode(error: unknown) {
  if (!(error instanceof AppError)) return 'failed'
  if (error.code === 'voice_key_invalid') return 'voice_key_missing'

  return resultCodes.has(error.code) ? error.code : 'failed'
}
