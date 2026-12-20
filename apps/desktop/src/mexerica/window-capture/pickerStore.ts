import { useSyncExternalStore } from 'react'

import { api } from '../../api'

let open = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function setWindowCapturePickerOpen(next: boolean): void {
  if (open === next) return
  open = next
  for (const listener of listeners) listener()
}

export function useWindowCapturePickerOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  )
}

export async function startWindowCapture(): Promise<void> {
  const started = await api.windowCaptureStart()

  if (started.picker) setWindowCapturePickerOpen(true)
}
