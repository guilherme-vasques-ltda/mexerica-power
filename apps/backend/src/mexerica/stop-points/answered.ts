// MEP-1782: which question a turn's message answers, and the stop points of the run that asked it.
import { agentConversations } from '@/lib/agent/db/shared'

import { keptDecisionId } from './decision-id'

type Delivered = { metadata?: unknown; chat?: { decisionReplyTo?: string } }
type Turn = { sessionId: string; teamId: string; decisionReplyTo?: string }

/**
 * The points of the runs whose questions these messages answer, by the server's notice or by the
 * person's own reply in the chat. Read from the question's record, never from what a message says.
 */
export async function answeredStopPoints(
  turn: Turn,
  inputs: readonly Delivered[],
): Promise<string[]> {
  const ids = new Set(
    [
      turn.decisionReplyTo,
      ...inputs.flatMap(({ metadata, chat }) => [
        keptDecisionId((metadata ?? {}) as Parameters<typeof keptDecisionId>[0]).decisionId,
        chat?.decisionReplyTo,
      ]),
    ].filter((id) => id !== undefined),
  )

  if (!ids.size) return []
  const asked = await agentConversations().findOne(
    { sessionId: turn.sessionId, teamId: turn.teamId },
    { projection: { inputRequests: 1, closedInputRequests: 1 } },
  )

  return [...(asked?.inputRequests ?? []), ...(asked?.closedInputRequests ?? [])].flatMap(
    ({ id, runStopPoints }) => (ids.has(id) ? (runStopPoints ?? []) : []),
  )
}

/** The points the running turn is under, to keep with a question it asks. */
export async function runStopPointsOf(turn: {
  sessionId: string
  teamId: string
}): Promise<{ runStopPoints?: string[] }> {
  const conversation = await agentConversations().findOne(
    { sessionId: turn.sessionId, teamId: turn.teamId },
    { projection: { 'claudeCodePreviewContext.runStopPoints': 1 } },
  )
  const points = conversation?.claudeCodePreviewContext?.runStopPoints

  return points?.length ? { runStopPoints: points } : {}
}
