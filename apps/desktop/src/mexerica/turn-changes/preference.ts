// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const TURN_CHANGES_ENABLED_KEY = 'mexerica.turnChanges.enabled'
export const TURN_CHANGES_LAYOUT_KEY = 'mexerica.turnChanges.layout'
export const TURN_CHANGES_IGNORE_WHITESPACE_KEY = 'mexerica.turnChanges.ignoreWhitespace'
export const TURN_CHANGES_COLOR_BLIND_KEY = 'mexerica.turnChanges.colorBlind'

export type TurnChangesLayout = 'stacked' | 'side-by-side'

const KEYS = new Set([
  TURN_CHANGES_ENABLED_KEY,
  TURN_CHANGES_LAYOUT_KEY,
  TURN_CHANGES_IGNORE_WHITESPACE_KEY,
  TURN_CHANGES_COLOR_BLIND_KEY,
])
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || KEYS.has(event.key)) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

function useStored<T>(read: () => T, fallback: T): T {
  return useSyncExternalStore(subscribe, read, () => fallback)
}

export function readTurnChangesEnabled(): boolean {
  return readLocalStorage(TURN_CHANGES_ENABLED_KEY) !== 'off'
}

export function setTurnChangesEnabled(enabled: boolean): void {
  writeLocalStorage(TURN_CHANGES_ENABLED_KEY, enabled ? 'on' : 'off')
  notify()
}

export function useTurnChangesEnabled(): boolean {
  return useStored(readTurnChangesEnabled, true)
}

export function readTurnChangesLayout(): TurnChangesLayout {
  return readLocalStorage(TURN_CHANGES_LAYOUT_KEY) === 'side-by-side' ? 'side-by-side' : 'stacked'
}

export function setTurnChangesLayout(layout: TurnChangesLayout): void {
  writeLocalStorage(TURN_CHANGES_LAYOUT_KEY, layout)
  notify()
}

export function useTurnChangesLayout(): TurnChangesLayout {
  return useStored(readTurnChangesLayout, 'stacked')
}

export function readTurnChangesIgnoreWhitespace(): boolean {
  return readLocalStorage(TURN_CHANGES_IGNORE_WHITESPACE_KEY) === 'on'
}

export function setTurnChangesIgnoreWhitespace(enabled: boolean): void {
  writeLocalStorage(TURN_CHANGES_IGNORE_WHITESPACE_KEY, enabled ? 'on' : 'off')
  notify()
}

export function useTurnChangesIgnoreWhitespace(): boolean {
  return useStored(readTurnChangesIgnoreWhitespace, false)
}

export function readTurnChangesColorBlind(): boolean {
  return readLocalStorage(TURN_CHANGES_COLOR_BLIND_KEY) === 'on'
}

export function setTurnChangesColorBlind(enabled: boolean): void {
  writeLocalStorage(TURN_CHANGES_COLOR_BLIND_KEY, enabled ? 'on' : 'off')
  notify()
}

export function useTurnChangesColorBlind(): boolean {
  return useStored(readTurnChangesColorBlind, false)
}
