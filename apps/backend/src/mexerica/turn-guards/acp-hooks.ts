// Where the turn watchdog meets the ACP client: one watchdog per prompt, the
// stall window held while it says the turn is not stuck, and permission waits
// marked as a person's.
import { createTurnWatchdog } from './turn-watchdog'

import type { TurnWatchdog } from './turn-watchdog'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

type Timer = ReturnType<typeof setTimeout>
type WatchedCall = { watchdog?: TurnWatchdog; timer: Timer; arm: (progress?: boolean) => Timer }

export function promptWatchdog(onAgentUpdate?: (update: PreviewAgentUpdate) => void): TurnWatchdog {
  return createTurnWatchdog({
    onQuiet: (state) => onAgentUpdate?.({ kind: 'turn-quiet', ...state }),
  })
}

/**
 * At any deadline of a prompt (no progress, or no frame at all): true when it
 * was re-armed because a person is deciding or a tool is still running. Silence
 * is then not a lost connection; a real drop arrives as the socket closing.
 */
export function holdsTurn(call: WatchedCall | undefined): boolean {
  if (!call?.watchdog || call.watchdog.checkStall() === 'stall') return false
  call.timer = call.arm(true)

  return true
}

/** Marks every prompt of the session as waiting on a person; returns the release. */
export function personWaits(
  calls: Iterable<{ sessionId?: string; watchdog?: TurnWatchdog }>,
  sessionId: string,
): () => void {
  const releases = [...calls]
    .filter((call) => call.sessionId === sessionId)
    .map((call) => call.watchdog?.humanWait())

  return () => {
    for (const release of releases) release?.()
  }
}
