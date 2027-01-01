import { agentConversations } from '@/lib/agent/db'

export type PlanFirst = {
  stage: 'planning' | 'waiting' | 'approved' | 'abandoned'
  /** Goes up when the person asks for another plan, so an approval never lands on a newer one. */
  version: number
  /** The project's own folder. The plan is made in a copy; the approved work is done here. */
  source?: string
}

export async function planFirstOf(sessionId: string): Promise<PlanFirst | undefined> {
  const found = await agentConversations().findOne(
    { sessionId },
    { projection: { mexericaPlanFirst: 1 } },
  )

  return found?.mexericaPlanFirst
}
