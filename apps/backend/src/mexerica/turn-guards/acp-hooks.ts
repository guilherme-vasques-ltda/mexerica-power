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

/** At a call's deadline: true when it was re-armed because the turn is not stuck. */
export function holdsStalledTurn(call: WatchedCall | undefined, stalled: boolean): boolean {
  if (!call?.watchdog || !stalled || call.watchdog.checkStall() === 'stall') return false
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
