// Who may be cited in a project's conversation (MEP-2961): the Agents its person added, and those
// already linked to it. Only the person's own private Agent, asked again at every use. Adding one
// moves nothing and changes nothing it reaches in its own conversations.
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getBotTopicRoot } from '@/mexerica/bot-topics/root'
import { reservedRootOf } from '@/mexerica/reserved-bots/boundary'

import { projectAgents, setupCitedIndexes } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type Scope = { userId: string; teamId: string; projectId: string }

export type ProjectAgent = Pick<AgentConversation, 'sessionId' | 'avatar' | 'avatarBackground'> & {
  name: string
  provider?: string
  /** Added here, so it can be taken out; a linked one leaves from its own settings. */
  added: boolean
}

export const MAX_PROJECT_AGENTS = 12

/** The Agent as it stands now, or null once it may no longer be cited. */
export async function callableAgent(
  agentId: string,
  { userId, teamId }: Pick<Scope, 'userId' | 'teamId'>,
) {
  const bot = await getBotTopicRoot(agentId, { userId, teamId })

  if (!bot?.avatar || (await reservedRootOf(agentId))) return null

  return bot
}

const shown = (bot: AgentConversation, added: boolean): ProjectAgent => ({
  sessionId: bot.sessionId,
  name: bot.title ?? '',
  added,
  ...(bot.avatar ? { avatar: bot.avatar } : {}),
  ...(bot.avatarBackground ? { avatarBackground: bot.avatarBackground } : {}),
  ...(bot.agentRuntime ? { provider: bot.agentRuntime } : {}),
})

async function memberIds({ userId, teamId, projectId }: Scope) {
  const [added, linked] = await Promise.all([
    projectAgents().find({ teamId, projectId, userId }).sort({ addedAt: 1 }).toArray(),
    agentConversations()
      .find(
        {
          teamId,
          userId,
          mexericaProjectId: projectId,
          avatar: { $exists: true },
          projectBotOf: { $exists: false },
        },
        { projection: { sessionId: 1 } },
      )
      .toArray(),
  ])
  const ids = added.map((row) => row.agentId)

  return {
    added: new Set(ids),
    ids: [...new Set([...ids, ...linked.map((one) => one.sessionId)])],
  }
}

/** The Agents of this project that may answer in its conversation now. */
export async function projectMembers(scope: Scope): Promise<ProjectAgent[]> {
  const { ids, added } = await memberIds(scope)
  const found = await Promise.all(ids.map((id) => callableAgent(id, scope)))

  return found.flatMap((bot) => (bot ? [shown(bot, added.has(bot.sessionId))] : []))
}

export async function isProjectMember(scope: Scope, agentId: string) {
  return (await memberIds(scope)).ids.includes(agentId)
}

/** The person's other Agents that could be added. */
export async function addableAgents(scope: Scope): Promise<ProjectAgent[]> {
  const { userId, teamId } = scope
  const { ids } = await memberIds(scope)
  const rows = await agentConversations()
    .find(
      {
        teamId,
        userId,
        avatar: { $exists: true },
        archivedAt: { $exists: false },
        projectBotOf: { $exists: false },
        botTopicOf: { $exists: false },
        sessionId: { $nin: ids },
      },
      { projection: { sessionId: 1 } },
    )
    .sort({ createdAt: 1 })
    .limit(100)
    .toArray()
  const found = await Promise.all(rows.map((row) => callableAgent(row.sessionId, scope)))

  return found.flatMap((bot) => (bot ? [shown(bot, false)] : []))
}

export async function addProjectAgent(scope: Scope, agentId: string) {
  const { userId, teamId, projectId } = scope

  if (!(await callableAgent(agentId, scope)))
    throw new AppError(409, 'project_agent_unavailable', 'This Agent cannot join the project')
  if ((await memberIds(scope)).ids.length >= MAX_PROJECT_AGENTS)
    throw new AppError(409, 'project_agents_full', 'This project already has all its Agents')
  await setupCitedIndexes()
  await projectAgents().updateOne(
    { _id: `${projectId}:${agentId}` },
    { $setOnInsert: { teamId, userId, projectId, agentId, addedAt: new Date() } },
    { upsert: true },
  )
}
