import { logError } from '@/lib/observability'
import { sweepComposerReceipts } from '@/mexerica/decision-cards/chat-reply'
import { sweepLateAnswers } from '@/mexerica/decision-cards/late-answer'
import { pruneClosedApprovalCards } from '@/mexerica/decision-cards/store'

import { withdrawExpiredInputRequests } from './db/pending-decision'

/** Once a minute, questions past their `expiresAt` leave the Inbox unanswered. */
export function startDecisionExpirySweep() {
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      await Promise.all([
        withdrawExpiredInputRequests(),
        pruneClosedApprovalCards(),
        sweepLateAnswers(),
        sweepComposerReceipts(),
      ])
    } catch (error) {
      logError('agent.decision_expiry.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), 60_000)

  timer.unref()
  void sweep()

  return () => {
    clearInterval(timer)
  }
}
