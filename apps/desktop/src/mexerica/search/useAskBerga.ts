import { useCallback, useState } from 'react'

import { useBergaEnabled } from '../berga/queries'
import { useOpenBergaChat } from '../berga/shell'

import { ASK_BERGA_MIN } from './askBergaCommand'

import type { AskBerga } from './askBergaCommand'

/**
 * Asking Berga from ⌘K. The search stays open with its text until the chat answers, so a failure
 * loses nothing; closing it meanwhile drops the answer.
 */
export function useAskBerga({
  teamId,
  userId,
  typed,
  offered,
  onAsk,
  onConnectComputer,
}: {
  teamId: string
  userId: string
  typed: string
  offered: boolean
  onAsk: (sessionId: string, text: string) => void
  onConnectComputer: () => void
}): { ask: AskBerga | null; run: () => void } {
  const enabled = useBergaEnabled(teamId)
  const [needsComputer, setNeedsComputer] = useState(false)
  const text = typed.trim()
  const { open, pending } = useOpenBergaChat(
    teamId,
    userId,
    useCallback((sessionId: string) => onAsk(sessionId, text), [onAsk, text]),
  )

  return {
    ask:
      enabled && offered && text.length >= ASK_BERGA_MIN ? { text, pending, needsComputer } : null,
    run: () => {
      if (pending) return
      if (needsComputer) onConnectComputer()
      else void open().then((outcome) => setNeedsComputer(outcome === 'needs-computer'))
    },
  }
}
