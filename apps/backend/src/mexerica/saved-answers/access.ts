// Who may read or write a kept answer, always from live state.
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { getTeamMembership } from '@/lib/identity'
import { canManageTeamInstructions } from '@/lib/instructions/schema'
import { canEditProject, canSeeProject } from '@/mexerica/projects/access'
import { mongoProjectStore } from '@/mexerica/projects/store'

import type { Place } from './store'

export type Person = { userId: string; teamId: string }
export type Access = { see: boolean; write: boolean }

const NONE: Access = { see: false, write: false }

export async function accessTo({ userId, teamId }: Person, place: Place): Promise<Access> {
  const membership = await getTeamMembership(userId, teamId)

  if (!membership) return NONE
  if (place.scope === 'team')
    return { see: true, write: canManageTeamInstructions(membership.role) }
  if (place.scope === 'project') {
    const project = await mongoProjectStore.get(teamId, place.projectId)

    return project && canSeeProject(project, userId)
      ? { see: true, write: canEditProject(project, userId, membership.role) }
      : NONE
  }
  const agent = await agentConversations().findOne({
    _id: place.conversationObjectId,
    teamId,
    userId,
  })
  const owns = Boolean(agent && isBot(agent))

  return { see: owns, write: owns }
}
