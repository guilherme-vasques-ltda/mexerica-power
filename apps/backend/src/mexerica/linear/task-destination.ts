import { agentConversations } from '@/lib/agent/db'
import { isBot, readsConversation } from '@/lib/agent/db/access'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { currentEntry } from '@/mexerica/official-mcp/membership'
import { canSeeProject } from '@/mexerica/projects/access'
import { othersTalkTo } from '@/mexerica/projects/conversation'
import { mongoProjectStore } from '@/mexerica/projects/store'
import { effectiveCredentialAccess } from '@/routes/agent/credential-access'

import { grantViewOf } from './connections'
import { linearGrants } from './store'

import type { Owner, ViewGrants } from './connections'
import type { TaskConfirmInput } from './task-contract'
import type { AgentConversation } from '@/lib/agent/db'

const destinationDenied = () =>
  new AppError(404, 'linear_task_destination_unavailable', 'This Project or Bot is not available')

export async function currentTaskOwner(teamId: string, userId: string): Promise<Owner> {
  const [membership, member] = await Promise.all([
    currentEntry(teamId, userId),
    getTeamMembership(userId, teamId),
  ])

  if (membership === null || !member || member.role === 'VIEWER') throw destinationDenied()

  return { teamId, userId, membership, teamRole: member.role }
}

function taskBot(
  bot: AgentConversation | null,
  owner: Owner,
): bot is AgentConversation & {
  agentRuntime: NonNullable<AgentConversation['agentRuntime']>
} {
  return (
    isLiveBotOf(bot, owner.userId, owner.teamId) &&
    Boolean(bot.agentRuntime && bot.agentRuntime !== 'mexerica-engine') &&
    bot.generalAccess !== 'view' &&
    !othersTalkTo(bot) &&
    !bot.group &&
    !bot.externalBotPrivateRoom &&
    !bot.externalBotDirectLink &&
    !bot.agentSessionIds?.length &&
    !bot.guestAgentIds?.length
  )
}

async function taskGrants({ teamId, userId, membership }: Owner, account: string) {
  const rows = await linearGrants().find({ teamId, userId, membership, account }).toArray()

  return grantViewOf(rows, account)
}

async function botMayRead(bot: AgentConversation, grants: ViewGrants) {
  const selection = await effectiveCredentialAccess(bot)

  return (
    selection?.teamIdentity?.includes('linear') !== true &&
    (selection?.personalCredentialIds == null ||
      selection.personalCredentialIds.includes('linear')) &&
    (grants.bots.find((row) => row.botId === bot.sessionId)?.verbs ?? grants.newBots).includes(
      'read',
    )
  )
}

export async function taskOptions(owner: Owner, accountId: string) {
  const [projects, bots, grants] = await Promise.all([
    mongoProjectStore.list(owner.teamId),
    agentConversations()
      .find({
        teamId: owner.teamId,
        userId: owner.userId,
        kind: { $ne: 'channel' },
        avatar: { $type: 'string' },
        archivedAt: { $exists: false },
      })
      .sort({ createdAt: 1, sessionId: 1 })
      .limit(200)
      .toArray(),
    taskGrants(owner, accountId),
  ])
  const choices = await Promise.all(
    bots
      .filter((bot) => taskBot(bot, owner))
      .map(async (bot) =>
        (await botMayRead(bot, grants)) ? { id: bot.sessionId, name: bot.title } : null,
      ),
  )

  return {
    projects: projects
      .filter((project) => canSeeProject(project, owner.userId))
      .map((project) => ({ id: project._id, name: project.name })),
    bots: choices.filter((bot) => bot !== null),
  }
}

export async function taskDestination(
  owner: Owner,
  accountId: string,
  { projectId, botId }: Pick<TaskConfirmInput, 'projectId' | 'botId'>,
) {
  const [project, bot, grants] = await Promise.all([
    mongoProjectStore.get(owner.teamId, projectId),
    agentConversations().findOne({ teamId: owner.teamId, userId: owner.userId, sessionId: botId }),
    taskGrants(owner, accountId),
  ])

  if (
    !project ||
    !canSeeProject(project, owner.userId) ||
    !taskBot(bot, owner) ||
    !(await botMayRead(bot, grants))
  )
    throw destinationDenied()

  return { project, bot }
}

export async function taskVisible(owner: Owner, conversation: AgentConversation): Promise<boolean> {
  if (
    conversation.teamId !== owner.teamId ||
    conversation.archivedAt ||
    conversation.kind === 'channel' ||
    isBot(conversation) ||
    !readsConversation(conversation, owner.userId)
  )
    return false
  if (!conversation.mexericaProjectId) return true
  const project = await mongoProjectStore.get(owner.teamId, conversation.mexericaProjectId)

  return Boolean(project && canSeeProject(project, owner.userId))
}

export function isPrivateTask(conversation: AgentConversation, owner: Owner, botId: string) {
  return (
    conversation.teamId === owner.teamId &&
    conversation.userId === owner.userId &&
    conversation.parentSessionId === botId &&
    conversation.generalAccess === 'none' &&
    !othersTalkTo(conversation) &&
    !conversation.archivedAt &&
    !conversation.group &&
    !conversation.externalBotPrivateRoom &&
    !conversation.externalBotDirectLink &&
    !conversation.agentSessionIds?.length &&
    !conversation.guestAgentIds?.length &&
    !conversation.meeting
  )
}
