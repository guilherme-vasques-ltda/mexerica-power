// A task or Bot inside a project (MEP-500). A task gets its project with its first message and
// keeps it; a Bot's owner may move it into a project, or out, at any time.
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { isFirstTurn } from '@/routes/agent/chat-permission-mode'

import { canSeeProject } from './access'
import { placeNewTaskInGroup } from './area'
import { isProjectBot, projectBotProtected } from './bot-marker'
import { releaseFromProject } from './held-limit'
import { PROJECT_ID } from './schema'
import { mongoProjectStore } from './store'

import type { ProjectStore } from './store'
import type { AgentChatBody } from '@/routes/agent/types'

type Sent = Pick<
  AgentChatBody,
  'mexericaProjectId' | 'mexericaProjectGroupId' | 'resume' | 'messages' | 'baseIndex'
>
type NewTask = { sessionId: string; teamId: string; userId: string; actor: string }

/**
 * Places a new task in the project its owner picked with the first message. Anyone else's message,
 * a later one, a project the owner cannot see, or an id that is not one leaves it as it is: the
 * turn still runs.
 */
export async function placeNewTask(
  body: Sent,
  task: NewTask,
  store: ProjectStore = mongoProjectStore,
) {
  const { sessionId, teamId, userId, actor } = task
  const projectId: unknown = body.mexericaProjectId

  if (projectId === undefined || actor !== userId || !isFirstTurn(body, null)) return false
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) return false
  try {
    const project = await store.get(teamId, projectId)

    if (!project || !canSeeProject(project, userId)) return false
    const opening = body.messages[0]?.id
    const placed = await agentConversations().updateOne(
      { sessionId, teamId, userId, mexericaProjectId: { $exists: false } },
      {
        $set: {
          mexericaProjectId: projectId,
          ...(config.projectsArea && project.visibility === 'private' && opening
            ? { openingProjectRules: { messageId: opening } }
            : {}),
        },
      },
    )

    if (placed.modifiedCount === 0) return false
    // Never fails the turn: a group gone or not theirs leaves the task in "Soltas".
    if (config.projectsArea && body.mexericaProjectGroupId !== undefined)
      await placeNewTaskInGroup(
        { teamId, userId, projectId },
        sessionId,
        body.mexericaProjectGroupId,
      )

    return true
  } catch (error) {
    logEvent('warn', 'mexerica.projects.place_failed', {
      team_id: teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return false
  }
}

const SHARING = { public: 1, kind: 1, external: 1, participantIds: 1, generalAccess: 1 } as const

export type Sharing = {
  userId: string
  public?: boolean
  kind?: string
  external?: unknown
  participantIds?: string[]
  generalAccess?: string
}

/**
 * Whether anyone but its owner may talk to a Bot: public, a chat, external, with teammates in it,
 * or open for the team to reply. The project block would reach them, so such a Bot stays out of a
 * project not everyone sees.
 */
export function othersTalkTo(bot: Sharing): boolean {
  return Boolean(
    bot.public ||
    bot.kind === 'channel' ||
    bot.external ||
    bot.generalAccess === 'reply' ||
    bot.participantIds?.some((id) => id !== bot.userId),
  )
}

type BotMove = { sessionId: string; teamId: string; userId: string; projectId: string | null }

export async function moveBot(move: BotMove, store: ProjectStore = mongoProjectStore) {
  const { sessionId, teamId, userId, projectId } = move
  const bot = await agentConversations().findOne(
    { sessionId, teamId },
    { projection: { userId: 1, avatar: 1, projectBotOf: 1, ...SHARING } },
  )

  if (!bot?.avatar) throw new AppError(404, 'bot_not_found', 'Bot not found')
  if (bot.userId !== userId)
    throw new AppError(403, 'forbidden', 'Only its owner moves a Bot into a project')
  if (isProjectBot(bot)) throw projectBotProtected('move')
  if (projectId === null) {
    await agentConversations().updateOne(
      { sessionId, teamId },
      { $unset: { mexericaProjectId: '', bornInProject: '' } },
    )
    await releaseFromProject(sessionId, teamId)

    return
  }
  const project = await store.get(teamId, projectId)

  if (!project || !canSeeProject(project, userId))
    throw new AppError(404, 'project_not_found', 'Project not found')
  if (project.visibility !== 'team' && othersTalkTo(bot))
    throw new AppError(
      409,
      'project_bot_shared',
      'A Bot others talk to joins only projects the whole team sees',
    )
  await agentConversations().updateOne(
    { sessionId, teamId },
    { $set: { mexericaProjectId: projectId }, $unset: { bornInProject: '' } },
  )
  await releaseFromProject(sessionId, teamId)
}
