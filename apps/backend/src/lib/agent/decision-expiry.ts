// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'
import { sweepComposerReceipts } from '@/mexerica/decision-cards/chat-reply'
import { sweepLateAnswers } from '@/mexerica/decision-cards/late-answer'
import { reconcileApprovalWaits } from '@/mexerica/decision-cards/reconcile'
import { pruneClosedApprovalCards } from '@/mexerica/decision-cards/store'
import { sweepDroppedLines } from '@/mexerica/local-turn-disconnect'

import { withdrawExpiredInputRequests } from './db/pending-decision'

function startSweep(sweep: () => Promise<unknown>) {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await sweep()
    } catch (error) {
      logError('agent.decision_expiry.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), 60_000)

  timer.unref()
  void tick()

  return () => {
    clearInterval(timer)
  }
}

/** Once a minute, questions past their `expiresAt` leave the Inbox unanswered. */
export function startDecisionExpirySweep() {
  const stop = [
    startSweep(withdrawExpiredInputRequests),
    startSweep(reconcileApprovalWaits),
    startSweep(pruneClosedApprovalCards),
    startSweep(sweepLateAnswers),
    startSweep(sweepComposerReceipts),
    startSweep(sweepDroppedLines),
  ]

  return () => stop.forEach((sweep) => sweep())
}
