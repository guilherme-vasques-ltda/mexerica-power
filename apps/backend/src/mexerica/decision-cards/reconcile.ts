// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import {
  expirePreviewWait,
  readPreviewRequest,
  settlePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { logError } from '@/lib/observability'

import { closeUnanswered, hasNewCard } from './claimed-yes'
import { RUNTIME_CANCELLED, cutApproval } from './kept-yes'
import { doubtYes } from './late-answer'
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

/**
 * By this server's clock, past the lease of the turn that closed the card (1 min) and longer than the
 * computer waits for a server to come back and ask it again (2 min).
 */
const YES_GRACE_MS = 180_000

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

        const yes =
          card.status === 'finished'
            ? card.decision === 'allow' || (card.askedAgain && !hasNewCard(card, approvalCards!))
            : card.status === 'waiting' &&
              !current?.decision?.timedOut &&
              (card.yesAt !== undefined || current?.decision?.payload.decision === 'approved')

        if (yes) {
          const since = card.resolvedAt ?? card.deadlineAt ?? card.askedAt

          if (since.getTime() > now.getTime() - YES_GRACE_MS) continue
          await doubtYes(sessionId, card, current?.decision?.payload.resolutionId)
        } else if (!current) {
          await cutApproval(address, now)
          await closeUnanswered(address, now)
          continue
        } else if (current.decision) {
          if (current.decision.resolvedAt > cutoff.getTime()) continue
          if (current.decision.payload.reason === RUNTIME_CANCELLED)
            await cutApproval(address, now)
          await persistApprovalDecision(address, current.decision, current.wait?.toolCall)
        } else if (current.wait) {
          // On a lost race, leave the winning decision for the active waiter.
          if (!(await settlePreviewDecision({ ...address, payload: {} }, true))) continue
          await finishApprovalWait(address, 'timed_out', now, current.wait.toolCall)
        } else {
          await cutApproval(address, now)
          await closeUnanswered(address, now)
        }
        if (current?.wait) await expirePreviewWait(address)
        await markApprovalRuntimeReleased(address)
      } catch (error) {
        logError('agent.decision_cards.reconcile_failed', error, { session_id: sessionId })
      }
    }
}
