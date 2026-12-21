import { useSyncExternalStore } from 'react'

import {
  modelSelectionFromSnapshot,
  modelSelectionSnapshot,
  VOICE_MODEL_CHANGED,
} from './model-selection'
import { savedVoiceToText } from './voice-to-text'

import type { VoiceModelFunction } from '../../../shared/mexerica/voice/model-catalog'

function subscribe(notify: () => void) {
  window.addEventListener(VOICE_MODEL_CHANGED, notify)
  window.addEventListener('storage', notify)

  return () => {
    window.removeEventListener(VOICE_MODEL_CHANGED, notify)
    window.removeEventListener('storage', notify)
  }
}

export function useModelSelection(account: string | null, area: VoiceModelFunction) {
  const raw = useSyncExternalStore(
    subscribe,
    () => modelSelectionSnapshot(account, area),
    () => null,
  )

  return modelSelectionFromSnapshot(raw, area)
}

export function useLegacyDictationSelection(account: string | null) {
  return useSyncExternalStore(
    subscribe,
    () => savedVoiceToText(account),
    () => null,
  )
}
