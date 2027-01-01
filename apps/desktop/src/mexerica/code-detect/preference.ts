import { useSyncExternalStore } from 'react'

import { fenceDetectedCode } from '../../../../../packages/code-detect/src/detect.ts'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const DETECT_CODE_KEY = 'mexerica.detectCode'

const listeners = new Set<() => void>()
const read = () => readLocalStorage(DETECT_CODE_KEY) !== 'off'

export function setDetectCodeEnabled(on: boolean): void {
  writeLocalStorage(DETECT_CODE_KEY, on ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useDetectCodeEnabled(): boolean {
  return useSyncExternalStore(subscribe, read, () => true)
}

// A finished message is drawn again on every hover and reaction; its text is read once.
const LONG = 5_000
const KEPT = 50
const finished = new Map<string, string>()

function withCodeFences(text: string, streaming = false): string {
  if (streaming || text.length < LONG) return fenceDetectedCode(text, streaming)
  let shown = finished.get(text)

  if (shown === undefined) {
    shown = fenceDetectedCode(text)
    if (finished.size >= KEPT) finished.delete(finished.keys().next().value ?? '')
    finished.set(text, shown)
  }

  return shown
}

const asWritten = (text: string) => text

/** Puts the code found in a message in a code block, for display only. Apply it before linking names. */
export function useCodeFences(): (text: string, streaming?: boolean) => string {
  return useDetectCodeEnabled() ? withCodeFences : asWritten
}
