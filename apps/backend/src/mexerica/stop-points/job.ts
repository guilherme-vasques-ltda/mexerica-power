// MEP-1783: a job opened under the owner's stop points is under them too, in every turn it has, and
// so is any job it opens. They are the server's record, never what a prompt says.
import { agentConversations } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db'

/** The points the opener is under now: those of its running turn, and those it was opened with. */
export function stopPointsForJob(
  opener: Pick<AgentConversation, 'jobStopPoints' | 'claudeCodePreviewContext'>,
): string[] {
  return [
    ...new Set([
      ...(opener.jobStopPoints ?? []),
      ...(opener.claudeCodePreviewContext?.runStopPoints ?? []),
    ]),
  ]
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
