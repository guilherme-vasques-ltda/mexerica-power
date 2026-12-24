import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { guarding, markBots, markedBots, otherMembers, pluginMarkedBots } from './private-marks'

import type { AgentConversation } from '@/lib/agent/db/shared'

export const privateHistory = () =>
  new AppError(
    409,
    'plugin_private_history',
    'This conversation has data a Bot read through Mexerica Plugins, so only its owner can see it. To work with other people, start a new conversation.',
  )

/** What a marked Bot said stays where it was said: a chat it left, or the Task it became. */
export async function keepsHistory(current: AgentConversation) {
  return !isBot(current) && (await markedBots([current.sessionId])).size > 0
}

/**
 * Before a Bot leaves a chat. One only its owner reads keeps the Bot's mark and closes to the team;
 * one already shared with other people, or owned by someone else, stays as it is.
 */
export async function keepChatPrivate(channelId: string, botId: string) {
  if (!(await guarding()) || !(await markedBots([botId])).size) return
  const current = await agentConversations().findOne({ sessionId: channelId })

  if (!current?.teamId || !current.agentSessionIds?.includes(botId)) return
  if (!(await ownsBot(botId, current.userId)) || !(await onlyOwnerReads(current))) return
  await markBots({ teamId: current.teamId, userId: current.userId }, [channelId])
  if (generalAccessOf(current) !== 'none')
    await agentConversations().updateOne(
      { sessionId: channelId },
      { $set: { generalAccess: 'none' }, $inc: { notebookPublicEpoch: 1 } },
    )
}

/**
 * While a Bot is being deleted its conversation is gone; its mark still names its owner. A Bot that
 * counts as marked without one names nobody, and the chat stays private.
 */
async function ownsBot(botId: string, userId: string) {
  const projection = { userId: 1 }
  const [bot, mark] = await Promise.all([
    agentConversations().findOne({ sessionId: botId }, { projection }),
    pluginMarkedBots().findOne({ _id: botId }, { projection }),
  ])

  const owner = (bot ?? mark)?.userId

  return !owner || owner === userId
}

async function onlyOwnerReads(current: AgentConversation) {
  if (current.external || current.webhookId || current.guestAgentIds?.length) return false
  if ((current.participantIds ?? []).some((id) => id !== current.userId)) return false

  return (
    generalAccessOf(current) === 'none' ||
    !(await otherMembers(current.teamId ?? '', current.userId))
  )
}

/** A Bot is its owner's alone; a marked one made a Task stays so, whoever could read it before. */
export async function taskReadGrants(sessionId: string) {
  return (await guarding()) && (await markedBots([sessionId])).size
    ? { generalAccess: 'none' as const, participantIds: [] }
    : {}
}
