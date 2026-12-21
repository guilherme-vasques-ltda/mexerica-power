import { parseModelSelection } from '../../../shared/mexerica/voice/model-catalog.ts'

import type {
  ModelSelection,
  ReadingModelSelection,
  VoiceModel,
  VoiceModelCatalog,
  VoiceModelFunction,
  VoiceModelProvider,
} from '../../../shared/mexerica/voice/model-catalog.ts'
import type { SavedKey } from './saved-keys.ts'

export { parseModelSelection } from '../../../shared/mexerica/voice/model-catalog.ts'
export type {
  ModelSelection,
  ReadingModelSelection,
  VoiceModelSelection,
} from '../../../shared/mexerica/voice/model-catalog.ts'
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
