import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { guarding, markBots, markedBots, otherMembers, pluginMarkedBots } from './private-marks'

import type { ReadGrants } from '@/lib/agent/db/access'
import type { AgentConversation } from '@/lib/agent/db/shared'

export const privateHistory = () =>
  new AppError(
    409,
    'plugin_private_history',
    'This conversation has data a Bot read through Mexerica Plugins or from a Confluence page, so only its owner can see it. To work with other people, start a new conversation.',
  )

/**
 * What a marked Bot said stays where it was said: a chat it left, or the Task it became. A chat
 * still listing one that is a Bot no more (made a Task, or deleted) counts as already left.
 */
export async function keepsHistory(current: AgentConversation) {
  if (isBot(current)) return false
  const members = current.kind === 'channel' ? (current.agentSessionIds ?? []) : []
  const marked = await markedBots([current.sessionId, ...members])

  if (marked.has(current.sessionId)) return true
  if (!marked.size) return false
  const bots = await agentConversations()
    .find({ sessionId: { $in: [...marked] } }, { projection: { sessionId: 1, avatar: 1, kind: 1 } })
    .toArray()
  const still = new Set(bots.filter((bot) => isBot(bot)).map((bot) => bot.sessionId))

  for (const id of marked) if (!still.has(id) && (await leavesHistory(current, id))) return true

  return false
}

/** Whether what this Bot said in the chat is only its owner's to read. */
async function leavesHistory(current: AgentConversation, botId: string) {
  return (await ownsBot(botId, current.userId)) && (await onlyOwnerReads(current))
}

/**
 * Before a Bot leaves a chat. One only its owner reads keeps the Bot's mark and closes to the team;
 * one already shared with other people, or owned by someone else, stays as it is.
 */
export async function keepChatPrivate(channelId: string, botId: string) {
  if (!(await guarding()) || !(await markedBots([botId])).size) return
  const current = await agentConversations().findOne({ sessionId: channelId })

  if (!current?.teamId || !current.agentSessionIds?.includes(botId)) return
  if (!(await leavesHistory(current, botId))) return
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

/**
 * Before someone joins a team: people read an archived chat too, so one only its owner reads, with
 * a marked Bot in it, closes to the team. One other people already read stays as it is.
 */
export async function closeArchivedChats(teamId: string) {
  const chats = await agentConversations()
    .find({
      teamId,
      kind: 'channel',
      archivedAt: { $exists: true },
      generalAccess: { $ne: 'none' },
      'agentSessionIds.0': { $exists: true },
    })
    .toArray()
  const marked = await markedBots(chats.flatMap((chat) => chat.agentSessionIds ?? []))

  for (const chat of chats)
    for (const id of chat.agentSessionIds ?? [])
      if (marked.has(id) && (await leavesHistory(chat, id))) {
        await agentConversations().updateOne(
          { sessionId: chat.sessionId },
          { $set: { generalAccess: 'none' }, $inc: { notebookPublicEpoch: 1 } },
        )
        break
      }
}

/** A Bot is its owner's alone; a marked one made a Task stays so, whoever could read it before. */
export async function taskReadGrants(sessionId: string) {
  return (await guarding()) && (await markedBots([sessionId])).size
    ? { generalAccess: 'none' as const, participantIds: [] }
    : {}
}

/** Nobody but its owner reads a marked Bot, so nobody else starts out reading a Task it creates. */
export async function helperReadGrants(parent: AgentConversation): Promise<ReadGrants> {
  return isBot(parent) && (await guarding()) && (await markedBots([parent.sessionId])).size
    ? { generalAccess: 'none' }
    : parent
}
