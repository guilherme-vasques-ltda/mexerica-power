import { useEffect, useSyncExternalStore } from 'react'

import { api } from '../../api'

let enabled = true
let loaded = false
let pending: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function readWindowCaptureEnabled(): boolean {
  return enabled
}

export function loadWindowCaptureEnabled(): Promise<void> {
  if (loaded) return Promise.resolve()
  pending ??= api
    .windowCaptureGetState()
    .then((state) => {
      enabled = state.enabled
    })
    .catch(() => {})
    .finally(() => {
      loaded = true
      pending = null
      emit()
    })

  return pending
}

export async function setWindowCaptureEnabled(next: boolean): Promise<void> {
  enabled = next
  emit()
  try {
    const state = await api.windowCaptureSetEnabled(next)

    if (state.enabled !== enabled) {
      enabled = state.enabled
      emit()
    }
  } catch {
    // Keep the local choice for this run when main cannot be reached.
  }
}

export function useWindowCaptureEnabled(): boolean {
  useEffect(() => {
    void loadWindowCaptureEnabled()
  }, [])

  return useSyncExternalStore(subscribe, readWindowCaptureEnabled, () => true)
}
