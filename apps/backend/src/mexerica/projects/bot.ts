// A project's own Bot (MEP-1974): one for each private project, made the first time its maker opens the
// project and the same one ever after. It is a Bot like any other, so nobody else reads it, but it
// opens from its project instead of the Bots list, and nothing moves, shares or archives it while
// the project exists. It starts with no connection of the person's: its Git reach is the project's
// repositories (see github-scope.ts), and its computer is the one it runs on. A project that stops
// being private keeps its Bot, with what was said, and opens on it again once it is private again.
import { createHash } from 'node:crypto'

import { createBot } from '@/lib/agent/bots'
import { restoreArchivedConversation, setConversationArchived } from '@/lib/agent/db/archive'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { readProject } from './service'

import type { ProjectDoc } from './schema'
import type { ProjectActor, ProjectDeps } from './service'
import type { AgentCredentialAccess } from '@/lib/agent/db/credential-access'
import type { AgentConversation } from '@/lib/agent/db/shared'

const DUPLICATE_KEY = 11000

/** The Bot's name until its person gives it another: the project's, which the app shows beside it. */
const botName = (projectName: string) => projectName

/** The same project always asks for the same Bot, so two first opens at once cannot make two. */
export function projectBotSessionId(teamId: string, projectId: string): string {
  const hex = createHash('sha256').update(`project-bot:${teamId}:${projectId}`).digest('hex')

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

/**
 * No connection of the person's. GitHub alone is left out of the selection, which the server reads
 * as the team's installations, and the project then narrows them to the repositories it lists.
 */
function projectBotCredentials(userId: string): AgentCredentialAccess {
  const { githubInstallationIds: _git, ...none } = noConversationCredentials(userId)

  return none
}

export type ProjectBotDeps = {
  create: typeof createBot
}

const liveDeps: ProjectBotDeps = { create: createBot }

const runtimeRequired = (cause: AppError) =>
  new AppError(
    409,
    'project_bot_runtime_required',
    'The project’s Bot needs an AI in this team. Add one in Settings → Computers and sign it in.',
    undefined,
    { cause },
  )

const find = (project: ProjectDoc) =>
  agentConversations().findOne(
    {
      sessionId: projectBotSessionId(project.teamId, project._id),
      teamId: project.teamId,
      projectBotOf: project._id,
    },
    {
      projection: {
        sessionId: 1,
        title: 1,
        userId: 1,
        archivedAt: 1,
        avatar: 1,
        avatarBackground: 1,
      },
    },
  )

async function make(project: ProjectDoc, locale: string | undefined, deps: ProjectBotDeps) {
  try {
    await deps.create(
      project.createdBy,
      project.teamId,
      false,
      {
        source: { via: 'new_bot' },
        title: botName(project.name),
        credentialAccess: projectBotCredentials(project.createdBy),
        projectBotOf: project._id,
        ...(locale ? { locale } : {}),
      },
      projectBotSessionId(project.teamId, project._id),
    )
  } catch (error) {
    if ((error as { code?: unknown }).code === DUPLICATE_KEY) return
    if (error instanceof AppError && error.code.endsWith('_setup_required'))
      throw runtimeRequired(error)
    throw error
  }
}

/** What the app needs to show whose chat this is. */
export type OpenedBot = Pick<AgentConversation, 'sessionId' | 'avatar' | 'avatarBackground'> & {
  name: string
}

/** Opens the project's Bot for its maker, making it only when the project never had one. */
export async function openProjectBot(
  live: ProjectDeps,
  actor: ProjectActor,
  projectId: string,
  locale?: string,
  deps: ProjectBotDeps = liveDeps,
): Promise<OpenedBot> {
  const project = await readProject(live, actor, projectId)

  if (project.createdBy !== actor.userId)
    throw new AppError(
      403,
      'project_bot_owner_only',
      'Only the person who made the project talks with its Bot',
    )
  if (project.visibility !== 'private')
    throw new AppError(
      409,
      'project_bot_private_only',
      'Only a private project opens on a Bot of its own',
    )
  let bot = await find(project)

  if (!bot) {
    await make(project, locale, deps)
    bot = await find(project)
    if (!bot) throw new Error('The project’s Bot could not be created')
    logEvent('info', 'mexerica.projects.bot_opened', {
      team_id: project.teamId,
      session_id: bot.sessionId,
    })
    // The project may have been deleted while its Bot was being made.
    if (!(await live.store.get(project.teamId, projectId))) {
      await releaseProjectBot(project.teamId, projectId, actor.userId)
      throw new AppError(404, 'project_not_found', 'Project not found')
    }
  }
  if (bot.userId !== actor.userId)
    throw new AppError(409, 'project_bot_unavailable', 'This project’s Bot is not available')
  if (bot.archivedAt)
    await restoreArchivedConversation(bot.sessionId, { source: 'user', userId: actor.userId })

  const { sessionId, title, avatar, avatarBackground } = bot

  return {
    sessionId,
    name: title,
    ...(avatar ? { avatar } : {}),
    ...(avatarBackground ? { avatarBackground } : {}),
  }
}

/** The project took another name: its Bot follows, unless its person had named it. */
export async function renameProjectBot(project: ProjectDoc, before: string): Promise<void> {
  if (project.name === before) return
  try {
    await agentConversations().updateOne(
      {
        sessionId: projectBotSessionId(project.teamId, project._id),
        projectBotOf: project._id,
        title: botName(before),
      },
      { $set: { title: botName(project.name) } },
    )
  } catch (error) {
    // The project is already saved under its new name; the Bot's is only a label.
    logError('mexerica.projects.bot_rename_failed', error, { team_id: project.teamId })
  }
}

/**
 * The project is gone: its Bot becomes an ordinary archived one, so what was said there stays with
 * its person, who may read, restore or delete it. It keeps the project's id, which reaches no
 * repository any more.
 */
export async function releaseProjectBot(
  teamId: string,
  projectId: string,
  userId: string,
): Promise<void> {
  const sessionId = projectBotSessionId(teamId, projectId)

  await agentConversations().updateOne(
    { sessionId, teamId, projectBotOf: projectId },
    { $unset: { projectBotOf: '' }, $set: { projectBotId: sessionId } },
  )
  // Asked again even when it was already let go: the first time may have stopped right here.
  await setConversationArchived(sessionId, true, { source: 'user', userId })
}
