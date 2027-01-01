import { useSyncExternalStore } from 'react'

// Chosen for one request: never stored, and off again once that request leaves.
let picked = false
const listeners = new Set<() => void>()

export const planFirstPicked = () => picked

export function pickPlanFirst(value: boolean) {
  picked = value
  for (const listener of listeners) listener()
}

export function usePlanFirstPicked() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)

    return () => listeners.delete(listener)
  }, planFirstPicked)
}
