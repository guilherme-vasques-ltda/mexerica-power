import { useSyncExternalStore } from 'react'

import { EMPTY_ENGINE_UPDATES } from './contract'

import type { EngineUpdatesState } from './contract'

let current: EngineUpdatesState = EMPTY_ENGINE_UPDATES
let started = false
const listeners = new Set<() => void>()

function update(next: EngineUpdatesState): void {
  current = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  if (!started) {
    started = true
    try {
      void window.api.mexericaEngineUpdates().then(update, () => {})
      window.api.onMexericaEngineUpdates(update)
    } catch {
      // A window without the bridge shows no engines.
    }
  }
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The engines found on this computer and how their updates stand, pushed on every change. */
export function useEngineUpdates(): EngineUpdatesState {
  return useSyncExternalStore(subscribe, () => current)
}

export const setEngineUpdates = update
