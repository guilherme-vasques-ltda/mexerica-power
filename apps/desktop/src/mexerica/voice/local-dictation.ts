import { useSyncExternalStore } from 'react'

import { VOICE_MODEL_CHANGED } from './model-selection.ts'

const keyOf = (account: string) => `mexerica.voice.localDictation.${account}`

const browserStorage = (): Storage | undefined =>
  typeof localStorage === 'undefined' ? undefined : localStorage

/**
 * Whether the person chose dictation on this computer. Kept apart from the service they picked,
 * which comes back as it was once this is turned off.
 */
export const localDictationOn = (
  account: string | null,
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): boolean => Boolean(account && storage?.getItem(keyOf(account)) === 'on')

export function saveLocalDictation(
  account: string | null,
  on: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = browserStorage(),
) {
  if (!account || !storage) return
  if (on) storage.setItem(keyOf(account), 'on')
  else storage.removeItem(keyOf(account))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(VOICE_MODEL_CHANGED))
}

function subscribe(notify: () => void) {
  window.addEventListener(VOICE_MODEL_CHANGED, notify)
  window.addEventListener('storage', notify)

  return () => {
    window.removeEventListener(VOICE_MODEL_CHANGED, notify)
    window.removeEventListener('storage', notify)
  }
}

export const useLocalDictationOn = (account: string | null): boolean =>
  useSyncExternalStore(
    subscribe,
    () => localDictationOn(account),
    () => false,
  )
