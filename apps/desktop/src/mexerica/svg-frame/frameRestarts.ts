import { useSyncExternalStore } from 'react'

import type { PreviewWatchApi } from '../../../shared/mexerica/preview-watch'

/** Absent outside the app, as in a preview page. */
export const previewWatchApi = () => window.api as Partial<PreviewWatchApi> | undefined

let restarts = 0
let listening = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  if (!listening) {
    listening = true
    previewWatchApi()?.onMexericaFramesRestarted?.(() => {
      restarts += 1
      for (const each of listeners) each()
    })
  }
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** A key for an isolated frame: it changes when the process they share was closed. */
export const useFrameRestarts = () => useSyncExternalStore(subscribe, () => restarts)
