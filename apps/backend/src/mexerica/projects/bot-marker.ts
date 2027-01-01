// The server's mark of a project's own Bot (MEP-1974) and of the work it opened, kept free of heavy
// imports so the core conversation stores can check it without an import cycle. Only the server
// writes it, on insert: a name, a face or a place in a project never makes a Bot the project's.
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Marked = Pick<AgentConversation, 'sessionId' | 'projectBotOf' | 'projectBotId'>

/** Every conversation but the projects' own Bots, as a Mongo filter: they open from their project. */
export const NOT_PROJECT_BOT = { projectBotOf: { $exists: false } } as const

/** The database itself refuses a second Bot for the same project, and finds the work they opened. */
export async function setupProjectBotIndex(): Promise<void> {
  await agentConversations().createIndex(
    { teamId: 1, projectBotOf: 1 },
    {
      name: 'one_bot_per_project',
      unique: true,
      background: true,
      partialFilterExpression: { projectBotOf: { $exists: true } },
    },
  )
  await agentConversations().createIndex(
    { teamId: 1, projectBotId: 1 },
    {
      name: 'work_of_project_bots',
      background: true,
      partialFilterExpression: { projectBotId: { $exists: true } },
    },
  )
}

export const isProjectBot = (conversation: Pick<Marked, 'projectBotOf'> | null | undefined) =>
  conversation?.projectBotOf !== undefined

/** The project's Bot this conversation is, or was opened by at any depth. */
export const projectBotAbove = (conversation: Marked | null | undefined): string | null =>
  (isProjectBot(conversation) ? conversation?.sessionId : conversation?.projectBotId) ?? null

/** What work opened by a project's Bot, or below it, is born with: the project and that Bot. */
export function projectWorkOf(parent: Marked & Pick<AgentConversation, 'mexericaProjectId'>): {
  projectWork?: { projectId: string; botId: string }
} {
  const botId = projectBotAbove(parent)
  const projectId = parent.projectBotOf ?? parent.mexericaProjectId

  return botId && projectId ? { projectWork: { projectId, botId } } : {}
}

export type ProjectBotAction = 'archive' | 'convert' | 'move' | 'share' | 'reparent'

const REASONS: Record<ProjectBotAction, string> = {
  archive: 'A project keeps its Bot: it is archived only when the project is deleted.',
  convert: 'A project’s Bot cannot become a task.',
  move: 'A project’s Bot stays in its project.',
  share: 'A project’s Bot talks only with the person who made the project.',
  reparent: 'A project’s Bot is never nested under or above another conversation.',
}

export const projectBotProtected = (action: ProjectBotAction) =>
  new AppError(409, 'project_bot_protected', REASONS[action], { action })

/** Throws `project_bot_protected` when any of `sessionIds` is a project's own Bot. */
export async function refuseProjectBot(
  action: ProjectBotAction,
  ...sessionIds: string[]
): Promise<void> {
  const found = await agentConversations().findOne(
    { sessionId: { $in: sessionIds }, projectBotOf: { $exists: true } },
    { projection: { _id: 1 } },
  )

  if (found) throw projectBotProtected(action)
}
