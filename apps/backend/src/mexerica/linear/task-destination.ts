// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db'
import { isBot, readsConversation } from '@/lib/agent/db/access'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { currentEntry } from '@/mexerica/official-mcp/membership'
import { effectiveCredentialAccess } from '@/mexerica/personal-owner-access'
import { canSeeProject } from '@/mexerica/projects/access'
import { othersTalkTo } from '@/mexerica/projects/conversation'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { grantsForAccount } from './connections'

import type { Owner, ViewGrants } from './connections'
import type { TaskConfirmInput } from './task-contract'
import type { LinearVerb } from './types'
import type { AgentConversation } from '@/lib/agent/db'

const destinationDenied = () =>
  new AppError(404, 'linear_task_destination_unavailable', 'This Project or Bot is not available')

export async function currentTaskOwner(teamId: string, userId: string): Promise<Owner> {
  const [membership, member] = await Promise.all([
    currentEntry(teamId, userId),
    getTeamMembership(userId, teamId),
  ])

  if (membership === null || (member?.role !== 'ADMINISTRATOR' && member?.role !== 'EDITOR'))
    throw destinationDenied()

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
    bot.generalAccess === 'none' &&
    !othersTalkTo(bot) &&
    !bot.group &&
    !bot.externalBotPrivateRoom &&
    !bot.externalBotDirectLink &&
    !('botToBot' in bot && bot.botToBot) &&
    !bot.meeting &&
    !bot.agentSessionIds?.length &&
    !bot.guestAgentIds?.length
  )
}

/** Whether the person's grant and the Bot's own account choice let it do this in Linear. */
export async function botMay(bot: AgentConversation, grants: ViewGrants, verb: LinearVerb) {
  const verbs = grants.bots.find((row) => row.botId === bot.sessionId)?.verbs ?? grants.newBots

  return verbs.includes(verb) && ownLinearSelected(bot)
}

/** Whether a conversation's connections include the person's own Linear. */
export async function ownLinearSelected(conversation: AgentConversation) {
  try {
    const { teamIdentity, personalCredentialIds } =
      (await effectiveCredentialAccess(conversation)) ?? {}

    return (
      (teamIdentity === undefined ||
        (Array.isArray(teamIdentity) && !teamIdentity.includes('linear'))) &&
      (personalCredentialIds === undefined ||
        (Array.isArray(personalCredentialIds) && personalCredentialIds.includes('linear')))
    )
  } catch {
    return false
  }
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
    grantsForAccount(owner, accountId),
  ])
  const choices = await Promise.all(
    bots
      .filter((bot) => taskBot(bot, owner))
      .map(async (bot) =>
        (await botMay(bot, grants, 'read')) ? { id: bot.sessionId, name: bot.title } : null,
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
    grantsForAccount(owner, accountId),
  ])

  if (
    !project ||
    !canSeeProject(project, owner.userId) ||
    !taskBot(bot, owner) ||
    !(await botMay(bot, grants, 'read'))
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
