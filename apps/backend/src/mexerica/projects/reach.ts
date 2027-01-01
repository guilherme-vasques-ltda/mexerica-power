// Which project a conversation may still use, and what its Agent hears once it lost one.
import { canSeeProject } from './access'
import { othersTalkTo } from './conversation'
import { mongoProjectStore } from './store'

import type { Sharing } from './conversation'
import type { ProjectStore } from './store'
import type { AgentConversation } from '@/lib/agent/db'

type Placed = Pick<AgentConversation, 'userId' | 'teamId'> &
  Sharing & { mexericaProjectId?: string }

/** The project this conversation may use now: its owner sees it, and so may whoever talks there. */
export async function projectInReach(conversation: Placed, store: ProjectStore) {
  if (!conversation.teamId || !conversation.mexericaProjectId) return null
  const project = await store.get(conversation.teamId, conversation.mexericaProjectId)

  if (!project || !canSeeProject(project, conversation.userId)) return null
  // A project that stopped being the team's no longer reaches a chat others talk in.
  if (project.visibility !== 'team' && othersTalkTo(conversation)) return null

  return project
}

/**
 * Told in place of the project's block once the conversation lost the project. Its session still
 * holds what earlier turns were given, and a block that only goes missing says nothing about that.
 */
export async function lostProjectBlock(
  conversation: Placed | null | undefined,
  store: ProjectStore = mongoProjectStore,
): Promise<string> {
  if (!conversation?.teamId || !conversation.mexericaProjectId) return ''
  const lost = await projectInReach(conversation, store).then(
    (project) => !project,
    () => false,
  )

  return lost
    ? '\n\n<mexerica_project>\nThis conversation no longer has access to the project it was in. What it was told or read about that project is withdrawn: its notes, decisions, rules, instructions, Wiki and files. Do not state, repeat, summarize or hint at any of it, even when it appears earlier in this conversation or you already answered with it. When asked, say that this conversation no longer has access to the project. The company Wiki and everything else still apply.\n</mexerica_project>'
    : ''
}
