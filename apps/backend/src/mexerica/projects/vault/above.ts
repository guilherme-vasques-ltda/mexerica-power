// The project a conversation works for when a Vault item is asked for (MEP-2945). Unlike the
// repositories' limit it never answers "none" when it cannot tell: a conversation missing on the way
// up is an error, and the caller gives no item. Free of heavy imports: the conversation store uses it.
import { agentConversations } from '@/lib/agent/db/shared'

import { projectLimitOf } from '../held-limit'

const FIELDS = {
  sessionId: 1,
  teamId: 1,
  parentSessionId: 1,
  botTopicOf: 1,
  projectBotOf: 1,
  mexericaProjectId: 1,
  bornInProject: 1,
} as const

type Placed = {
  teamId?: string
  parentSessionId?: string
  botTopicOf?: string
  projectBotOf?: string
  mexericaProjectId?: string
  bornInProject?: string
}

class MissingConversation extends Error {}

/** Throws when it cannot tell: what the caller guards then stays closed. */
export async function projectAbove(
  sessionId: string,
  teamId: string,
  below: readonly string[] = [],
): Promise<string | null> {
  if (below.includes(sessionId)) throw new Error('A conversation is above itself')
  const current: Placed | null = await agentConversations().findOne(
    { sessionId },
    { projection: FIELDS },
  )

  if (current?.teamId !== teamId) throw new MissingConversation(sessionId)
  const placed = current.projectBotOf ?? current.mexericaProjectId

  if (placed) return placed
  const kept = (await projectLimitOf(sessionId)) ?? current.bornInProject ?? null
  const parent = current.parentSessionId ?? current.botTopicOf

  if (!parent) return kept
  try {
    const above = await projectAbove(parent, teamId, [...below, sessionId])

    // Its parent went to another project, or out of one: neither speaks for it.
    if (kept && above !== kept) throw new Error('Two projects for one conversation')

    return above
  } catch (error) {
    if (kept && error instanceof MissingConversation) return kept
    throw error
  }
}

/** What work opened under another conversation keeps, so it stays the project's without its parent. */
export async function bornIn(data: {
  teamId?: string
  parentSessionId?: string
}): Promise<{ bornInProject?: string }> {
  if (!data.teamId || !data.parentSessionId) return {}
  // When this cannot tell, it is asked again as an item is opened, and gives none there.
  const project = await projectAbove(data.parentSessionId, data.teamId).catch(() => null)

  return project ? { bornInProject: project } : {}
}
