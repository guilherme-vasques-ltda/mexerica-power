// The one rule for using other Agents in a project's conversation (MEP-2961): the project is its
// person's alone, and that person is the one asking.
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { mongoProjectStore } from '../store'

import type { Scope } from './members'

export async function privateProject({ teamId, userId, projectId }: Scope) {
  const project = await mongoProjectStore.get(teamId, projectId)

  return project?.visibility === 'private' && project.createdBy === userId ? project : null
}

/** The project and the conversation of its own Agent, or why other Agents are not available. */
export async function requireProject(scope: Scope) {
  const project = await privateProject(scope)

  if (!project) throw new AppError(404, 'project_not_found', 'Project not found')
  const bot = await agentConversations().findOne({
    teamId: scope.teamId,
    userId: scope.userId,
    projectBotOf: scope.projectId,
  })

  if (!bot)
    throw new AppError(409, 'project_bot_unavailable', 'This project’s Bot is not available')

  return { project, bot }
}
