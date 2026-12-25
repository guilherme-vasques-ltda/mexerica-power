// Where the text of a page a Bot read may be: the Bot, the chat it was read in, and what was copied
// from either. No copy reaches more people, and no other Bot reads it, than the page's reading allowed.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import { externalLinks } from '../internal-audience'
import { markBots, privateBot } from '../plugins/private-bots'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter } from 'mongodb'

type Scope = { teamId: string; userId: string }

type Mark = Scope & { _id: string; page?: true }

/** The plugins' marks, where `page` tells the ones a page left. */
const marks = () => db().collection<Mark>('mexerica_coding_marked_bots')

export async function markPage(scope: Scope, sessionIds: string[]) {
  await markBots(scope, sessionIds)
  await marks().updateMany({ _id: { $in: sessionIds } }, { $set: { page: true } })
}

async function pagesIn(filter: Filter<Mark>): Promise<Set<string>> {
  let marked: ReturnType<typeof marks>

  try {
    marked = marks()
  } catch {
    // No database here means no mark was ever written to it either.
    return new Set()
  }
  const rows = await marked.find({ ...filter, page: true }, { projection: { _id: 1 } }).toArray()

  return new Set(rows.map((row) => row._id))
}

export const holdPage = (sessionIds: string[]) => pagesIn({ _id: { $in: sessionIds } })

const onlyOwner = (row: AgentConversation, owner: string) =>
  row.userId === owner &&
  generalAccessOf(row) === 'none' &&
  !row.participantIds?.some((id) => id !== owner) &&
  !row.external &&
  !row.webhookId &&
  !row.guestAgentIds?.length &&
  !row.public

const roomsOf = (botId: string) => agentConversations().find({ agentSessionIds: botId }).toArray()

/** Whether every other Bot that shares a chat with this one, archived or not, may read pages too. */
export async function noOtherBotReads(botId: string): Promise<boolean> {
  const others = (await roomsOf(botId))
    .flatMap((room) => room.agentSessionIds ?? [])
    .filter((id) => id !== botId)

  return !others.length || (await holdPage(others)).size === new Set(others).size
}

/**
 * Before a Bot enters a chat. Where the chat, or a Bot in it, holds a page, each Bot there must be
 * its owner's alone in every chat it is in, and from then on is held to the same rule.
 */
export async function guardPageJoin(channelId: string, botId: string) {
  const room = await agentConversations().findOne({ sessionId: channelId })
  const members = room?.agentSessionIds ?? []

  if (!room || members.includes(botId)) return
  const bots = [...members, botId]
  const held = await holdPage([channelId, ...bots])

  if (!held.size) return
  if (!room.teamId || !onlyOwner(room, room.userId)) throw privateBot()
  for (const id of bots) {
    if (held.has(id)) continue
    const [bot, rooms] = await Promise.all([
      agentConversations().findOne({ sessionId: id }),
      roomsOf(id),
    ])
    const alone = rooms.every(
      (other) =>
        other.sessionId === channelId ||
        (onlyOwner(other, room.userId) && other.agentSessionIds?.length === 1),
    )
    const links = await externalLinks([channelId, id, ...rooms.map((other) => other.sessionId)])

    if (!bot || !isBot(bot) || !onlyOwner(bot, room.userId) || !alone || links.size)
      throw privateBot()
  }
  await markPage({ teamId: room.teamId, userId: room.userId }, [channelId, ...bots])
}

/**
 * Before messages are stored as a conversation's history: one copied from where a page was read
 * keeps its rule, and does not enter a conversation other people already read. An append leaves
 * what the conversation already holds as it was, so only the messages it adds count.
 */
export async function keepCopyPrivate(
  { sessionId, userId, teamId = '' }: { sessionId: string; userId: string; teamId?: string },
  messages: { id: string }[],
  { append = false } = {},
) {
  const sources = await pagesIn({ userId, _id: { $ne: sessionId } })

  if (!sources.size) return
  let messageIds = messages.map(({ id }) => id)

  if (append) {
    const held = await agentMessages()
      .find({ userId, sessionId, messageId: { $in: messageIds } }, { projection: { messageId: 1 } })
      .toArray()
    const heldIds = new Set(held.map((message) => message.messageId))

    messageIds = messageIds.filter((id) => !heldIds.has(id))
  }
  const copied = await agentMessages().findOne(
    { userId, sessionId: { $in: [...sources] }, messageId: { $in: messageIds } },
    { projection: { _id: 1 } },
  )

  if (!copied) return
  const existing = await agentConversations().findOne({ sessionId })

  if (existing && !onlyOwner(existing, userId)) throw privateBot()
  await markPage({ teamId, userId }, [sessionId])
}

/** Before a conversation where a page was read opens a helper job or makes a Bot: the same rule holds it. */
export async function keepMadePrivate(from: Scope & { sessionId: string }, madeId: string) {
  if (await marks().findOne({ _id: from.sessionId, page: true }, { projection: { _id: 1 } }))
    await markPage({ teamId: from.teamId, userId: from.userId }, [madeId])
}

/** Whether a Bot may read or write to a conversation of someone it acts for, as far as pages go. */
export async function mayReachPage(observer: string, target: string): Promise<boolean> {
  const held = await holdPage([observer, target])

  return !held.has(target) || held.has(observer)
}

/** The conversations of these teams, and those in no team, that this Bot is not under the rule to read. */
export async function pagesHiddenFrom(teamIds: string[], observer: string): Promise<string[]> {
  if ((await holdPage([observer])).size) return []

  return [...(await pagesIn({ teamId: { $in: [...teamIds, ''] } }))]
}
