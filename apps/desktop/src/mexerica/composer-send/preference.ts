import { useSyncExternalStore } from 'react'

import { DEFAULT_COMPOSER_SEND_KEY_MODE, parseComposerSendKeyMode } from './mode.ts'

import type { ComposerSendKeyMode } from './mode.ts'

export const COMPOSER_SEND_KEY_STORAGE = 'mexerica.composerSendKey'
const listeners = new Set<() => void>()
let unavailableStorageMode: ComposerSendKeyMode | undefined

export function readComposerSendKeyMode(): ComposerSendKeyMode {
  if (unavailableStorageMode !== undefined) return unavailableStorageMode
  try {
    return parseComposerSendKeyMode(localStorage.getItem(COMPOSER_SEND_KEY_STORAGE))
  } catch {
    return DEFAULT_COMPOSER_SEND_KEY_MODE
  }
}

export function setComposerSendKeyMode(mode: ComposerSendKeyMode): void {
  try {
    localStorage.setItem(COMPOSER_SEND_KEY_STORAGE, mode)
    unavailableStorageMode = undefined
  } catch {
    unavailableStorageMode = mode
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  function onStorage(event: StorageEvent) {
    if (event.key === COMPOSER_SEND_KEY_STORAGE || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useComposerSendKeyMode(): ComposerSendKeyMode {
  return useSyncExternalStore(
    subscribe,
    readComposerSendKeyMode,
    () => DEFAULT_COMPOSER_SEND_KEY_MODE,
  )
}
