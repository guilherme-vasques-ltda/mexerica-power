import { useRef } from 'react'

import type { usePastedSecretGuard } from '../../../mexerica/paste-secret/usePastedSecretGuard'
import type { ComposerState } from './useComposerState'

export type OfflineComposer = {
  isOffline: boolean
  queue?: (text: string) => Promise<boolean>
  /** Mexerica (MEP-796): the server can hold a send for an offline computer here. */
  computerWait?: boolean
}

export function useOfflineSubmit(
  state: ComposerState,
  hold: ReturnType<typeof usePastedSecretGuard>['hold'],
  clearDraft: () => void,
  queue: OfflineComposer['queue'],
) {
  const queuing = useRef(false)

  return function submit(anyway = false) {
    if (!queue || queuing.current || state.composingRef.current || state.filePaths.length) return
    const text = state.readText().trim()

    if (!text || (!anyway && hold(text, () => submit(true)))) return
    queuing.current = true
    void queue(text)
      .then((saved) => {
        if (saved && state.readText().trim() === text && !state.filePaths.length) clearDraft()
      })
      .catch(() => {})
      .finally(() => {
        queuing.current = false
      })
  }
}
