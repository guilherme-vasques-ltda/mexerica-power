import { VOICE_PROVIDERS } from './providers.ts'

export const VOICE_KEY_PROVIDERS = [...VOICE_PROVIDERS, 'openrouter', 'vercel', 'qwen'] as const
export type VoiceKeyProvider = (typeof VOICE_KEY_PROVIDERS)[number]
export const VOICE_MODEL_PROVIDERS = [...VOICE_KEY_PROVIDERS, 'deepgram'] as const
export type VoiceModelProvider = (typeof VOICE_MODEL_PROVIDERS)[number]
export type VoiceModelFunction = 'tts' | 'stt'
export type VoiceModel = {
  provider: VoiceModelProvider
  model: string | null
  voices?: string[]
  accountVoices?: true
  keyStore?: 'voice' | 'transcription'
  audioFormats?: string[]
  languages?: string[]
  maxChars?: number
  availableUntil?: string
  funding: 'personal'
}
export type VoiceModelCatalog = {
  version: 1
  tts: VoiceModel[]
  stt: VoiceModel[]
  dictationModels?: Record<string, string>
}
export type VoiceModelSelection = { provider: VoiceModelProvider; model: string | null }
export type ReadingModelSelection = VoiceModelSelection & { voice: string }
export type ModelSelection = VoiceModelSelection & { voice?: string }

export function availableVoiceKeyProviders(
  voice: { keys: readonly VoiceKeyProvider[]; modelCatalog?: VoiceModelCatalog } | null,
): VoiceKeyProvider[] {
  if (!voice) return []
  const { tts = [], stt = [] } = voice.modelCatalog ?? {}

  return [
    ...new Set([
      ...voice.keys,
      ...[...tts, ...stt].flatMap(({ provider }) => (provider === 'deepgram' ? [] : [provider])),
    ]),
  ]
}

export const voiceModelId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256 && value.trim() === value

export const voiceModelProvider = (value: unknown) =>
  VOICE_MODEL_PROVIDERS.find((provider) => provider === value)

export function parseModelSelection(value: unknown, area: 'tts'): ReadingModelSelection | null
export function parseModelSelection(value: unknown, area: 'stt'): VoiceModelSelection | null
export function parseModelSelection(value: unknown, area: VoiceModelFunction): ModelSelection | null
export function parseModelSelection(
  value: unknown,
  area: VoiceModelFunction,
): ModelSelection | null {
  const { provider: raw, model, voice } = (value ?? {}) as Record<string, unknown>
  const provider = voiceModelProvider(raw)

  if (!provider || (model !== null && !voiceModelId(model))) return null
  if (area === 'tts') return voiceModelId(voice) ? { provider, model, voice } : null

  return { provider, model }
}

export function parseVoiceModelCatalog(value: unknown): VoiceModelCatalog | undefined {
  const catalog = value as Partial<
    Record<'version' | 'dictationModels' | VoiceModelFunction, unknown>
  > | null

  if (catalog?.version !== 1 || !Array.isArray(catalog.tts) || !Array.isArray(catalog.stt))
    return undefined

  const parse = (entries: unknown[], area: VoiceModelFunction): VoiceModel[] =>
    entries.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return []
      const {
        provider: raw,
        model,
        voices,
        accountVoices,
        keyStore,
        audioFormats,
        languages,
        maxChars,
        availableUntil,
        funding,
      } = entry as Record<string, unknown>
      const provider = voiceModelProvider(raw)
      const expectedKeyStore = provider === 'deepgram' ? 'transcription' : 'voice'

      if (
        !provider ||
        (model !== null && !voiceModelId(model)) ||
        (area === 'stt' && model === null) ||
        funding !== 'personal' ||
        (voices !== undefined && (!Array.isArray(voices) || !voices.every(voiceModelId))) ||
        (audioFormats !== undefined &&
          (!Array.isArray(audioFormats) || !audioFormats.every(voiceModelId))) ||
        (languages !== undefined &&
          (!Array.isArray(languages) || !languages.every(voiceModelId))) ||
        (keyStore !== undefined && keyStore !== expectedKeyStore)
      )
        return []

      return [
        {
          provider,
          model,
          ...(voices !== undefined && { voices: [...new Set(voices as string[])] }),
          ...(accountVoices === true && { accountVoices }),
          ...(keyStore !== undefined && { keyStore: expectedKeyStore }),
          ...(audioFormats !== undefined && {
            audioFormats: [...new Set(audioFormats as string[])],
          }),
          ...(languages !== undefined && { languages: [...new Set(languages as string[])] }),
          ...(typeof maxChars === 'number' &&
            Number.isSafeInteger(maxChars) &&
            maxChars > 1 && { maxChars }),
          ...(typeof availableUntil === 'string' &&
            Number.isFinite(Date.parse(availableUntil)) && { availableUntil }),
          funding,
        },
      ]
    })

  const defaults = catalog.dictationModels
  const dictationModels =
    defaults && typeof defaults === 'object'
      ? Object.fromEntries(
          Object.entries(defaults).filter(
            ([name, model]) =>
              (name === 'server' || voiceModelProvider(name)) && voiceModelId(model),
          ),
        )
      : undefined

  return {
    version: 1,
    tts: parse(catalog.tts, 'tts'),
    stt: parse(catalog.stt, 'stt'),
    ...(dictationModels && { dictationModels }),
  }
}
