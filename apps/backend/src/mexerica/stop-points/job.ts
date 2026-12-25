// MEP-1783: a job opened under the owner's stop points is under them too, in every turn it has, and
// so is any job it opens. They are the server's record, never what a prompt says.
import { agentConversations } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db'

/**
 * The points the opener is under now: those of its running turn, and those it was opened with.
 * `handed`: those of the conversation that asked, when another Bot opens the job for it.
 */
export function stopPointsForJob(
  opener: Pick<AgentConversation, 'jobStopPoints' | 'claudeCodePreviewContext'>,
  handed: readonly string[] = [],
): string[] {
  return [
    ...new Set([
      ...handed,
      ...(opener.jobStopPoints ?? []),
      ...(opener.claudeCodePreviewContext?.runStopPoints ?? []),
    ]),
  ]
}

/** The same, read for a conversation that asks for a job another one may open later. */
export async function stopPointsNow({
  sessionId,
  teamId,
}: {
  sessionId: string
  teamId: string
}): Promise<string[]> {
  const opener = await agentConversations().findOne(
    { sessionId, teamId },
    { projection: { jobStopPoints: 1, 'claudeCodePreviewContext.runStopPoints': 1 } },
  )

  return opener ? stopPointsForJob(opener) : []
}

export async function jobStopPointsOf(turn: {
  sessionId: string
  teamId: string
}): Promise<string[]> {
  const job = await agentConversations().findOne(
    { sessionId: turn.sessionId, teamId: turn.teamId },
    { projection: { jobStopPoints: 1 } },
  )

  return job?.jobStopPoints ?? []
}
