import { useRef } from 'react'

import type { OfferedSendActions } from '../../../mexerica/computer-wait/ComputerWaitOfferCard'
import type { usePastedSecretGuard } from '../../../mexerica/paste-secret/usePastedSecretGuard'
import type { ComposerState } from './useComposerState'

export type OfflineComposer = {
  isOffline: boolean
  queue?: (text: string) => Promise<boolean>
  /** Mexerica (MEP-796): the server can hold a send for an offline computer here. */
  computerWait?: boolean
  /** A send the server refused because its computer is offline, offering to hold it. */
  offered?: OfferedSendActions
}

export function useOfflineSubmit(
  state: ComposerState,
  hold: ReturnType<typeof usePastedSecretGuard>['hold'],
  clearDraft: () => void,
  queue: OfflineComposer['queue'],
  composeOutgoing?: (text: string) => string,
) {
  const queuing = useRef(false)

  return function submit(anyway = false) {
    if (!queue || queuing.current || state.composingRef.current || state.filePaths.length) return
    const raw = state.readText().trim()
    const text = composeOutgoing ? composeOutgoing(raw) : raw

    if (!text || (!anyway && hold(text, () => submit(true)))) return
    queuing.current = true
    void queue(text)
      .then((saved) => {
        if (saved && state.readText().trim() === raw && !state.filePaths.length) clearDraft()
      })
      .catch(() => {})
      .finally(() => {
        queuing.current = false
      })
  }
}
