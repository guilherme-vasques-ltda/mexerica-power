// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { localSwitch } from '../project-workspaces/local-switch.ts'

export const TURN_CHANGES_ENABLED_KEY = 'mexerica.turnChanges.enabled'
export const TURN_CHANGES_LAYOUT_KEY = 'mexerica.turnChanges.layout'
export const TURN_CHANGES_IGNORE_WHITESPACE_KEY = 'mexerica.turnChanges.ignoreWhitespace'
export const TURN_CHANGES_COLOR_BLIND_KEY = 'mexerica.turnChanges.colorBlind'

export type TurnChangesLayout = 'stacked' | 'side-by-side'

const enabled = localSwitch(TURN_CHANGES_ENABLED_KEY)
const ignoreWhitespace = localSwitch(TURN_CHANGES_IGNORE_WHITESPACE_KEY, false)
const colorBlind = localSwitch(TURN_CHANGES_COLOR_BLIND_KEY, false)

export const readTurnChangesEnabled = enabled.read
export const setTurnChangesEnabled = enabled.set
export const useTurnChangesEnabled = enabled.use

export const readTurnChangesIgnoreWhitespace = ignoreWhitespace.read
export const setTurnChangesIgnoreWhitespace = ignoreWhitespace.set
export const useTurnChangesIgnoreWhitespace = ignoreWhitespace.use

export const readTurnChangesColorBlind = colorBlind.read
export const setTurnChangesColorBlind = colorBlind.set
export const useTurnChangesColorBlind = colorBlind.use

const layoutListeners = new Set<() => void>()

function subscribeLayout(listener: () => void): () => void {
  layoutListeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TURN_CHANGES_LAYOUT_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    layoutListeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

export function readTurnChangesLayout(): TurnChangesLayout {
  return readLocalStorage(TURN_CHANGES_LAYOUT_KEY) === 'side-by-side' ? 'side-by-side' : 'stacked'
}

export function setTurnChangesLayout(layout: TurnChangesLayout): void {
  writeLocalStorage(TURN_CHANGES_LAYOUT_KEY, layout)
  for (const listener of layoutListeners) listener()
}

export function useTurnChangesLayout(): TurnChangesLayout {
  return useSyncExternalStore(subscribeLayout, readTurnChangesLayout, () => 'stacked')
}
