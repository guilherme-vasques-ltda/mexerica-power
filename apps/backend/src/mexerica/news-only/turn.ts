// MEP-1768: a turn that only fires of `news` automations started may end without telling anyone.
// Only the agent's explicit call says so, and only for that turn: anything unclear tells the person.
import { findProposedPlanNumberForConversation } from '@/lib/agent/plans'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { newsFires } from './fires'

import type { AgentSessionOrigin } from '@/lib/agent/message-origin'

type Turn = { sessionId: string; teamId: string; turnKey: string }

const active = ({ sessionId, teamId, turnKey }: Turn) => ({
  sessionId,
  teamId,
  'claudeCodePreviewContext.activeTurnKey': turnKey,
})

/** Marks the turn when every message it delivers is such a fire. A failed look says no. */
export async function openNewsTurn(
  turn: Turn,
  origin: AgentSessionOrigin,
  delivered: readonly { id: string; metadata?: unknown }[],
): Promise<boolean> {
  if (origin !== 'trigger' || delivered.length === 0) return false
  try {
    const fires = await newsFires(delivered)

    if (fires.length !== delivered.length || fires.some((fire) => !fire.alone)) return false
    const [single] = fires
    const fire =
      fires.length === 1 && single
        ? { triggerId: single.triggerId, messageId: single.messageId }
        : undefined
    const marked = await agentConversations().updateOne(active(turn), {
      $set: { 'claudeCodePreviewContext.newsTurn': fire ? { fire } : {} },
    })

    return marked.matchedCount > 0
  } catch (error) {
    logError('mexerica.news_only.open_failed', error, { session_id: turn.sessionId })

    return false
  }
}

/** The agent says there is no news. False when the running turn is not one that may. */
export async function recordNoNews(turn: Turn, reason: string): Promise<boolean> {
  const { matchedCount } = await agentConversations().updateOne(
    { ...active(turn), 'claudeCodePreviewContext.newsTurn': { $exists: true } },
    { $set: { 'claudeCodePreviewContext.newsTurn.noNews': reason } },
  )

  return matchedCount > 0
}

/**
 * Why the turn that is ending told of no news, or undefined to tell the person as usual. A plan or
 * a question it left for them is never hidden.
 */
export async function noNewsReason(
  turn: Turn & { userId: string },
  since: Date,
): Promise<string | undefined> {
  try {
    const conversation = await agentConversations().findOne(active(turn))
    const reason = conversation?.claudeCodePreviewContext?.newsTurn?.noNews

    if (!conversation || !reason) return undefined
    if (openInputRequests(conversation).some((request) => new Date(request.askedAt) >= since))
      return undefined
    const plan = await findProposedPlanNumberForConversation(
      turn.sessionId,
      { teamId: turn.teamId, userId: turn.userId },
      since,
    )

    return plan === null ? reason : undefined
  } catch (error) {
    logError('mexerica.news_only.close_failed', error, { session_id: turn.sessionId })

    return undefined
  }
}
