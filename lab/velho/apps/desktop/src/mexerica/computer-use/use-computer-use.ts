import { useSyncExternalStore } from 'react'

import type { ComputerUseState } from '../../../shared/mexerica/computer-use'

const IDLE: ComputerUseState = { paused: false, active: false }

let current = IDLE
let started = false
const listeners = new Set<() => void>()

export function setComputerUse(next: ComputerUseState): void {
  current = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  if (!started) {
    started = true
    try {
      void window.api.mexericaComputerUse().then(setComputerUse, () => {})
      window.api.onMexericaComputerUse(setComputerUse)
    } catch {
      // A window without the bridge has no computer to stop.
    }
  }
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** Whether a bot is using this computer and whether the person paused it, pushed on every change. */
export function useComputerUse(): ComputerUseState {
  return useSyncExternalStore(subscribe, () => current)
}
