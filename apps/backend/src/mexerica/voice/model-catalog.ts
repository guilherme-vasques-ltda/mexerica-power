import { DEFAULT_DICTATION_PROVIDERS, DEFAULT_READ_ALOUD_PROVIDERS } from '@/config/mexerica-voice'
import { AppError } from '@/lib/errors'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { STT_PROVIDERS } from './capabilities'
import {
  DICTATION_MODEL,
  DICTATION_MODELS,
  dictationProvider,
  dictationUnavailable,
} from './dictation'
import { gatewayVoiceProvider } from './model-adapter-contract'
import { SPEECH_VOICES } from './speech-voices'
import { TRANSCRIPTION } from './transcription'

import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { DictationProvider } from './dictation'
import type {
  AdapterVoiceProvider,
  GatewayVoiceProvider,
  VoiceModelAdapter,
} from './model-adapter-contract'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

export type CatalogProvider = VoiceProvider | DictationProvider | GatewayVoiceProvider

export type VoiceModel = {
  provider: CatalogProvider
  model: string | null
  voices?: readonly string[]
  accountVoices?: true
  audioFormats?: readonly string[]
  languages?: readonly string[]
  voiceLanguages?: Readonly<Record<string, readonly string[]>>
  maxChars?: number
  availableUntil?: string
  funding: 'personal'
  keyStore: 'voice' | 'transcription'
}

export type VoiceModelCatalog = {
  version: 1
  tts: VoiceModel[]
  stt: VoiceModel[]
  dictationModels: Record<string, string>
}

export const directDictationModels = (voice: VoiceCapabilities): Record<string, string> =>
  Object.fromEntries([
    ...STT_PROVIDERS.filter((provider) => voice.stt.includes(provider)).map((provider) => [
      provider,
      TRANSCRIPTION[provider].model,
    ]),
    ...(voice.dictation?.providers ?? []).map((provider) => [provider, DICTATION_MODEL[provider]]),
  ])

export const modelChoiceInvalid = () =>
  new AppError(422, 'voice_choice_invalid', 'This model or voice is not offered')

export const catalogVoiceAdapter = (
  adapters: readonly VoiceModelAdapter[] | undefined,
  provider: string,
) => adapters?.find((adapter) => adapter.provider === provider)

const entry = (provider: CatalogProvider, model: string | null): VoiceModel => ({
  provider,
  model,
  funding: 'personal',
  keyStore: provider === 'deepgram' ? 'transcription' : 'voice',
})

function offerRole(
  settings: MexericaVoiceSettings,
  provider: AdapterVoiceProvider,
  role: 'tts' | 'stt',
) {
  if (!settings[role] || (provider === 'meta' && !settings.metaDictationAuthorized)) return false

  const configured =
    role === 'tts'
      ? (settings.readAloudProviders ?? DEFAULT_READ_ALOUD_PROVIDERS)
      : (settings.dictationProviders ?? DEFAULT_DICTATION_PROVIDERS)

  return configured.includes(provider)
}

export function voiceModelCatalog(
  voice: VoiceCapabilities,
  settings: MexericaVoiceSettings,
  adapters: readonly VoiceModelAdapter[],
  now: Date,
  openAiTtsEnds: Date | undefined,
): VoiceModelCatalog {
  const tts = voice.tts.flatMap((provider) => {
    const { models, voices } = SPEECH_VOICES[provider]

    return (models.length > 0 ? models : [null]).map((model): VoiceModel => ({
      ...entry(provider, model),
      ...(ACCOUNT_VOICE_PROVIDERS.includes(provider) ? { accountVoices: true } : { voices }),
      ...(provider === 'openai' &&
        openAiTtsEnds && { availableUntil: openAiTtsEnds.toISOString() }),
    }))
  })
  const stt = [
    ...STT_PROVIDERS.filter((provider) => voice.stt.includes(provider)).map((provider) =>
      entry(provider, TRANSCRIPTION[provider].model),
    ),
    ...(voice.dictation?.providers ?? []).flatMap((provider) =>
      DICTATION_MODELS[provider].map((model): VoiceModel => ({
        ...entry(provider, model),
        ...(provider === 'meta' && { audioFormats: ['wav'] }),
      })),
    ),
  ]

  if (
    !voice.tts.includes('openai') &&
    voice.keys.includes('openai') &&
    openAiTtsEnds &&
    now < openAiTtsEnds &&
    offerRole(settings, 'openai', 'tts')
  ) {
    const { models, voices } = SPEECH_VOICES.openai

    for (const model of models)
      tts.push({ ...entry('openai', model), voices, availableUntil: openAiTtsEnds.toISOString() })
  }

  for (const { provider, checkKey, tts: speech, stt: dictation } of adapters) {
    if (gatewayVoiceProvider(provider) && !checkKey) continue
    if (speech && offerRole(settings, provider, 'tts')) {
      for (const model of speech.models) {
        if (tts.some((option) => option.provider === provider && option.model === model.model))
          continue
        if (!model.voices.length && !model.accountVoices) continue
        tts.push({ ...entry(provider, model.model), ...model })
      }
    }
    if (dictation && offerRole(settings, provider, 'stt')) {
      for (const model of dictation.models) {
        if (stt.some((option) => option.provider === provider && option.model === model.model))
          continue
        stt.push({ ...entry(provider, model.model), ...model })
      }
    }
  }

  return {
    version: 1,
    tts,
    stt,
    dictationModels: { server: TRANSCRIPTION.openai.model, ...directDictationModels(voice) },
  }
}

export const hasCatalogVoiceProvider = (catalog: VoiceModelCatalog | undefined, provider: string) =>
  catalog?.tts.some((item) => item.provider === provider) ||
  catalog?.stt.some((item) => item.provider === provider)

export function sentDictationModel(
  body: Record<string, unknown>,
  catalog: VoiceModelCatalog | undefined,
): VoiceModel | undefined {
  if (body.model === undefined && body.catalogProvider === undefined) return undefined
  const selected = catalog?.stt.find(
    ({ provider, model }) => provider === body.catalogProvider && model === body.model,
  )

  if (!selected || body.provider !== undefined) throw modelChoiceInvalid()

  return selected
}

export function legacyDictationProvider(value: string, offer: VoiceCapabilities | undefined) {
  const stt = STT_PROVIDERS.find((name) => name === value)

  if (stt) {
    if (!offer?.stt.includes(stt)) throw dictationUnavailable()

    return stt
  }
  if (!dictationProvider(value)) throw new AppError(404, 'not_found', 'Unknown voice provider')
  if (!offer?.dictation?.providers.includes(value)) throw dictationUnavailable()

  return value
}
