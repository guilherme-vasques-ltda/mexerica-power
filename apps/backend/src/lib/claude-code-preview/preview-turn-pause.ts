// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The run-side half of a blocking decision: while a Claude Code turn is
// parked inside an MCP tool, the desktop expects the SSE stream to END (that
// is what triggers its client-tool phase and its approve/deny resume POST)
// and then re-attaches on a NEW streamId. This watcher tells the seam when to
// close the current run and which stream to adopt for the continuation.
import { pushedRequests } from '@/mexerica/decision-cards/pushed-requests'

import { onDecisionHeard } from './decision-heard'
import { listPendingPreviewWaits, takePreviewDecision } from './decision-waiter'

import type { PreviewDecision, PreviewWait } from './decision-waiter'
import type { PushedRequests } from '@/mexerica/decision-cards/pushed-requests'

export type PreviewPauseWatcher = {
  userId: string
  sessionId: string
  signal: AbortSignal
  onPause: (wait: PreviewWait) => void | Promise<void>
  onAnswered?: (wait: PreviewWait) => void
  onResume: (wait: PreviewWait, decision: PreviewDecision) => void | Promise<void>
  pollMs?: number
  /** What the runtime pushes: with nothing open, the watcher then looks when that changes. */
  pushed?: PushedRequests
}

const DEFAULT_POLL_MS = 500

/**
 * Watches the wait store for the turn's lifetime. Each new wait fires `onPause`
 * once; its decision fires `onResume` once, as soon as the call that waits for it
 * reads it here, or at the next look when that call runs on another replica.
 * Resolves when the signal aborts.
 */
export async function watchPreviewTurnPauses(watcher: PreviewPauseWatcher): Promise<void> {
  const pollMs = watcher.pollMs ?? DEFAULT_POLL_MS
  const pushed = watcher.pushed ?? pushedRequests()
  const seen = new Map<string, PreviewWait>()
  const resolved = new Set<string>()
  const stopListening = onDecisionHeard(watcher.sessionId, async (wait, decision) => {
    const { waitId } = wait

    if (wait.userId !== watcher.userId || watcher.signal.aborted || resolved.has(waitId)) return
    watcher.onAnswered?.(wait)
    if (wait.kind === 'agent-permission') return
    const paused = seen.has(waitId)

    // Marked even when never listed: a list already in flight would close the new stream.
    seen.set(waitId, wait)
    resolved.add(waitId)
    // The stream of a wait that was never listed is still open: only a new one moves it.
    if (paused || decision.streamId) await watcher.onResume(wait, decision)
  })

  while (!watcher.signal.aborted) {
    let looked = false

    try {
      const pending = await listPendingPreviewWaits(watcher.userId, watcher.sessionId)

      for (const wait of pending) {
        // The permission bridge owns these: the turn stays live while it waits.
        if (wait.kind === 'agent-permission' || seen.has(wait.waitId)) continue
        seen.set(wait.waitId, wait)
        await watcher.onPause(wait)
      }
      for (const [waitId, wait] of seen) {
        if (resolved.has(waitId)) continue
        const decision = await takePreviewDecision(watcher.userId, watcher.sessionId, waitId)

        // The waiting call may have told it while this read was on its way.
        if (!decision || resolved.has(waitId)) continue
        resolved.add(waitId)
        watcher.onAnswered?.(wait)
        await watcher.onResume(wait, decision)
      }
      looked = true
    } catch {
      // Store hiccups are transient; the next tick retries.
    }
    // A look that failed and a card still open keep the short wait.
    await pushed.next(pollMs, looked && resolved.size === seen.size, watcher.signal)
  }
  stopListening()
}
