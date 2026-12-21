import { voiceModelId, voiceModelProvider } from './model-catalog.ts'

import type {
  VoiceModel,
  VoiceModelCatalog,
  VoiceModelFunction,
  VoiceModelProvider,
} from './model-catalog.ts'
import type { SavedKey } from './saved-keys.ts'

export type VoiceModelSelection = { provider: VoiceModelProvider; model: string | null }
export type ReadingModelSelection = VoiceModelSelection & { voice: string }
export type ModelSelection = VoiceModelSelection & { voice?: string }
export type ModelKey = SavedKey<VoiceModelProvider>

const prefix = 'mexerica.voice.model'

export const VOICE_MODEL_CHANGED = 'mexerica:voice-model-changed'

const keyOf = (account: string, area: VoiceModelFunction) => `${prefix}.${area}.${account}`

const browserStorage = () => (typeof localStorage === 'undefined' ? undefined : localStorage)

export const modelSelectionSnapshot = (
  account: string | null,
  area: VoiceModelFunction,
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
) => (account ? (storage?.getItem(keyOf(account, area)) ?? null) : null)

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

export function savedModelSelection(
  account: string | null,
  area: 'tts',
  storage?: Pick<Storage, 'getItem'>,
): ReadingModelSelection | null
export function savedModelSelection(
  account: string | null,
  area: VoiceModelFunction,
  storage?: Pick<Storage, 'getItem'>,
): ModelSelection | null
export function savedModelSelection(
  account: string | null,
  area: VoiceModelFunction,
  storage?: Pick<Storage, 'getItem'>,
): ModelSelection | null {
  return modelSelectionFromSnapshot(modelSelectionSnapshot(account, area, storage), area)
}

export function modelSelectionFromSnapshot(raw: string | null, area: VoiceModelFunction) {
  try {
    return raw ? parseModelSelection(JSON.parse(raw), area) : null
  } catch {
    return null
  }
}

export function saveModelSelection(
  account: string | null,
  area: VoiceModelFunction,
  value: ModelSelection | null,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = browserStorage(),
) {
  if (!account || !storage) return
  const key = keyOf(account, area)

  if (value) storage.setItem(key, JSON.stringify(value))
  else storage.removeItem(key)
}

export function offeredModel(
  area: VoiceModelFunction,
  catalog: VoiceModelCatalog | undefined,
  choice: ModelSelection,
): VoiceModel | undefined {
  return catalog?.[area].find(
    (model) =>
      model.provider === choice.provider &&
      model.model === choice.model &&
      (area === 'stt' ||
        (choice.voice !== undefined &&
          (model.accountVoices || model.voices?.includes(choice.voice)))),
  )
}

export function modelChoiceHeld(
  area: VoiceModelFunction,
  catalog: VoiceModelCatalog | undefined,
  choice: ModelSelection,
  keys: ModelKey[] | undefined,
): 'voice_choice_invalid' | 'voice_key_lost' | null {
  if (!offeredModel(area, catalog, choice)) return 'voice_choice_invalid'
  if (!keys?.some((key) => key.provider === choice.provider && key.status === 'ok'))
    return 'voice_key_lost'

  return null
}
