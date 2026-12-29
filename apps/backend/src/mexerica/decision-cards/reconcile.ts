// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import {
  expirePreviewWait,
  readPreviewRequest,
  settlePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { logError } from '@/lib/observability'

import {
  chatsWithCard,
  finishApprovalWait,
  markApprovalRuntimeReleased,
  persistApprovalDecision,
} from './store'

// An active waiter polls every 500 ms. Give it a minute past its deadline to
// consume the winning runtime decision before taking over abandoned cleanup.
const WAIT_GRACE_MS = 60_000
const LEGACY_WAIT_MS = 120_000

export async function reconcileApprovalWaits(now = new Date()) {
  const cutoff = new Date(now.getTime() - WAIT_GRACE_MS)
  const legacyCutoff = new Date(cutoff.getTime() - LEGACY_WAIT_MS)
  const due = {
    status: { $exists: true },
    runtimeReleased: { $ne: true },
    $or: [
      { deadlineAt: { $lte: cutoff } },
      { deadlineAt: { $exists: false }, askedAt: { $lte: legacyCutoff } },
    ],
  }
  const rows = agentConversations().find(chatsWithCard(due), {
    projection: { sessionId: 1, approvalCards: 1 },
  })

  for await (const { sessionId, approvalCards } of rows)
    for (const card of approvalCards ?? []) {
      if (
        card.runtimeReleased ||
        (card.deadlineAt ? card.deadlineAt > cutoff : card.askedAt > legacyCutoff)
      )
        continue
      const address = { sessionId, userId: card.actorUserId, waitId: card.waitId }

      try {
        const current = await readPreviewRequest(address).catch(() => null)

        if (!current) {
          await finishApprovalWait(address, 'finished', now)
          continue
        }
        if (current.decision) {
          if (current.decision.resolvedAt > cutoff.getTime()) continue
          await persistApprovalDecision(address, current.decision, current.wait?.toolCall)
        } else if (current.wait) {
          // On a lost race, leave the winning decision for the active waiter.
          if (!(await settlePreviewDecision({ ...address, payload: {} }, true))) continue
          await finishApprovalWait(address, 'timed_out', now, current.wait.toolCall)
        } else {
          await finishApprovalWait(address, 'finished', now)
        }
        if (current.wait) await expirePreviewWait(address)
        await markApprovalRuntimeReleased(address)
      } catch (error) {
        logError('agent.decision_cards.reconcile_failed', error, { session_id: sessionId })
      }
    }
}
