// The projects a person sees, as Berga reads them, and the one way through the line around a
// project's own Bot (projects/bot-wall.ts): the private Berga chat of the person who made a private
// project may give its Bot a step. Nobody else's chat, and no other Bot, passes here.
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { canSeeProject } from '../projects/access'
import { isProjectBot } from '../projects/bot-marker'
import { mongoProjectStore } from '../projects/store'
import { reservedRootOf } from '../reserved-bots/boundary'

import { BERGA_SOURCE } from './marker'

import type { ProjectDoc } from '../projects/schema'
import type { BergaScope } from './marker'
import type { AgentConversation } from '@/lib/agent/db/shared'

export type ProjectOfStep = { id: string; name: string }

type ProjectBot = Pick<
  AgentConversation,
  'sessionId' | 'userId' | 'teamId' | 'projectBotOf' | 'archivedAt'
>

export type BergaProject = ProjectOfStep & {
  /** Its Agent, which takes a step as `botId`. */
  botId?: string
  /** Why it takes none: `shared` has no Agent of its own, `not_opened` was never opened by its maker. */
  unavailable?: 'shared' | 'not_opened'
}

const MAX_PROJECTS = 60

export const bergaProjectsOn = () => config.mexericaBergaProjects && config.projectsArea

const ownPrivate = (project: ProjectDoc, userId: string) =>
  project.visibility === 'private' && project.createdBy === userId

/** Every project the person sees now, and the Agent that takes work for it. */
export async function bergaProjects(
  scope: BergaScope,
): Promise<{ projects: BergaProject[]; moreProjects?: true } | undefined> {
  if (!bergaProjectsOn()) return undefined
  const seen = (await mongoProjectStore.list(scope.teamId)).filter((project) =>
    canSeeProject(project, scope.userId),
  )
  const shown = seen.slice(-MAX_PROJECTS).reverse()
  const own = shown.filter((project) => ownPrivate(project, scope.userId))
  const bots = own.length
    ? await agentConversations()
        .find(
          {
            ...scope,
            projectBotOf: { $in: own.map((project) => project._id) },
            archivedAt: { $exists: false },
            reservedFromBots: { $ne: true },
          },
          { projection: { sessionId: 1, projectBotOf: 1 } },
        )
        .toArray()
    : []
  const botOf = new Map(bots.map((bot) => [bot.projectBotOf, bot.sessionId]))

  return {
    projects: shown.map((project) => {
      const botId = botOf.get(project._id)
      const why = ownPrivate(project, scope.userId) ? 'not_opened' : 'shared'

      return {
        id: project._id,
        name: project.name,
        ...(botId ? { botId } : { unavailable: why }),
      }
    }),
    ...(seen.length > shown.length ? { moreProjects: true as const } : {}),
  }
}

/** The project this Bot works for, while the person may still give it work; null otherwise. */
export async function ownProjectOf(
  scope: BergaScope,
  bot: ProjectBot,
): Promise<ProjectOfStep | null> {
  if (!bergaProjectsOn() || !bot.projectBotOf || bot.archivedAt) return null
  if (bot.userId !== scope.userId || bot.teamId !== scope.teamId) return null
  const project = await mongoProjectStore.get(scope.teamId, bot.projectBotOf)

  return project && ownPrivate(project, scope.userId)
    ? { id: project._id, name: project.name }
    : null
}

/** Whether the chat that asks may give this project's Bot a step. */
export async function mayGiveProjectWork(
  scope: BergaScope,
  bot: ProjectBot,
  originSessionId: string,
): Promise<boolean> {
  if (!(await ownProjectOf(scope, bot)) || (await reservedRootOf(bot.sessionId))) return false

  return Boolean(
    await agentConversations().findOne(
      { sessionId: originSessionId, ...scope, 'metadata.source': BERGA_SOURCE },
      { projection: { _id: 1 } },
    ),
  )
}

/**
 * The project of each Bot in a request. A project's Bot reads nothing outside its project, so a
 * step of it cannot wait on another Bot's result.
 */
export async function projectsOfSteps(
  scope: BergaScope,
  steps: readonly { botId: string; dependsOn: number[] }[],
  bots: ReadonlyMap<string, AgentConversation>,
): Promise<Map<string, ProjectOfStep>> {
  for (const { botId, dependsOn } of steps)
    if (isProjectBot(bots.get(botId)) && dependsOn.some((index) => steps[index]?.botId !== botId))
      throw new AppError(
        400,
        'berga_steps_invalid',
        'A project’s Bot reads only its own project, so its step cannot depend on another Bot’s. Ask for that step first, then send what it needs in a new request.',
      )
  const found = new Map<string, ProjectOfStep>()

  for (const [botId, bot] of bots) {
    const project = await ownProjectOf(scope, bot)

    if (project) found.set(botId, project)
  }

  return found
}
