import { useSyncExternalStore } from 'react'

import { api } from '../api'

import type { LocalDiagnosticsState } from '../../shared/types/local-diagnostics-types'

const listeners = new Set<() => void>()
let current: LocalDiagnosticsState | null = null
let stop: (() => void) | undefined
let generation = 0

function subscribe(notify: () => void) {
  listeners.add(notify)
  if (listeners.size === 1 && typeof api.onLocalDiagnosticsEvent === 'function') {
    const started = ++generation
    const update = (next: LocalDiagnosticsState) => {
      if (generation !== started || (current && next.revision <= current.revision)) return
      current = next
      for (const listener of listeners) listener()
    }

    try {
      stop = api.onLocalDiagnosticsEvent(({ state }) => update(state))
      void api.localDiagnosticsGetState().then(update, () => undefined)
    } catch {
      // The bridge can be unavailable when this view is hosted outside Electron.
      stop?.()
      stop = undefined
    }
  }

  return () => {
    listeners.delete(notify)
    if (listeners.size) return
    generation++
    stop?.()
    stop = undefined
    current = null
  }
}

export function useLocalDiagnostics() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )
}
