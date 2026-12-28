// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBotChat } from '@/lib/agent/db/archive'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { parsePlanUpdate, reportedPlanPartial } from '@/lib/claude-code-preview/plan-update'

import { TAIL } from './source'

import type { BotChatPlanSource, BotRef, ChatRef, Run } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanReport } from '@/lib/claude-code-preview/plan-update'

/** The Bot of the viewer's own private chat with one Bot: no group, outside chat or other member. */
export function privateBotOf(chat: ChatRef, viewerId: string): string | null {
  const botId = chat.agentSessionIds?.[0]

  return botId &&
    chat.userId === viewerId &&
    isBotChat(chat) &&
    !chat.external &&
    !chat.externalBotDirectLink &&
    !chat.externalBotPrivateRoom
    ? botId
    : null
}

/**
 * Whether a message is the wake notice the server wrote for this chat, bringing
 * a post the viewer wrote in it. The notice's sender, link and post are the
 * server's own record, not words anyone typed.
 */
export async function isNoticeOfChat(
  value: unknown,
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<boolean> {
  const metadata = parseMessageMetadata(value)
  const postId = metadata?.channelPost?.id

  if (
    !metadata ||
    !postId ||
    metadata.source !== 'agent.resource' ||
    metadata.sender.type !== 'system' ||
    metadata.sender.id !== `${CHANNEL_SENDER_PREFIX}${chat.sessionId}` ||
    metadata.resourceUrl !== `/teams/${chat.teamId ?? ''}/agent/${chat.sessionId}`
  )
    return false
  const post = await source.post(chat.sessionId, chat.userId, postId)
  const author = post && parseMessageMetadata(post.metadata)?.sender

  return author?.type === 'user' && author.id === viewerId
}

/** The last turn of a transcript tail: the user messages that opened it, then the assistant's. */
export function lastTurn(tail: AgentMessage[]) {
  let answered = tail.length

  while (tail[answered - 1]?.role === 'assistant') answered--
  let opened = answered

  while (tail[opened - 1]?.role === 'user') opened--
  // A tail that begins inside the opening could hide a message that is not the chat's.
  if (opened === 0 && tail.length >= TAIL) return null
  const opening = tail.slice(opened, answered)

  return opening.length > 0 ? { opening, answer: tail.slice(answered) } : null
}

/** Every message that opened a turn is the server's own wake notice of this chat. */
export async function openedByChat(
  opening: AgentMessage[],
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<boolean> {
  for (const message of opening)
    if (!(await isNoticeOfChat(message.metadata, chat, viewerId, source))) return false

  return true
}

/** Whether everything steered into a turn, as its transcript or frames hold it, is this chat's own notice. */
export async function steeredByChat(
  receipts: unknown[],
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<boolean> {
  for (const receipt of receipts)
    if (
      !(await isNoticeOfChat(
        (receipt as { metadata?: unknown } | null | undefined)?.metadata,
        chat,
        viewerId,
        source,
      ))
    )
      return false

  return true
}

/** The checklist an agent reported, masked again here; null when it is not a readable list. */
export function reportedPlan(input: unknown): PlanReport | null {
  const { todos, partial } = (input ?? {}) as { todos?: unknown; partial?: unknown }
  const parsed = parsePlanUpdate({ entries: todos })?.update

  if (!parsed || !Array.isArray(todos)) return null
  const cut = parsed.partial === true || reportedPlanPartial(partial, todos.length)

  return { entries: parsed.entries, ...(cut === undefined ? {} : { partial: cut }) }
}

/** What stands behind a plan, a stamp or a read: this chat, its Bot and the Bot's running turn. */
export type Origin = {
  chat: ChatRef
  bot: BotRef
  run: Run
  opening: AgentMessage[]
}

/** The chat and the Bot behind it, read afresh: the viewer's own private 1:1 with their Bot. */
export async function chatOf(chat: ChatRef, viewerId: string, source: BotChatPlanSource) {
  const current = await source.chat(chat.sessionId, viewerId, chat.teamId ?? '')
  const botId = current && privateBotOf(current, viewerId)
  const bot = botId && current.teamId ? await source.bot(botId, viewerId, current.teamId) : null

  return current && botId && bot && current.teamId === chat.teamId
    ? { chat: current, botId, bot }
    : null
}

/**
 * The Bot's running turn, proven to be this chat's alone: the run is the viewer's, it answers
 * this chat and no other, and every message that opened it is the server's wake notice of this
 * chat for a post the viewer wrote.
 */
export async function runningOrigin(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<Origin | null> {
  const found = await chatOf(chat, viewerId, source)
  const run = found && (await source.run(found.bot.userId, found.bot.sessionId))

  if (!found || !run || run.actorUserId !== viewerId) return null
  const channels = await source.runChannels(found.bot.userId, run)

  if (channels?.length !== 1 || channels[0] !== found.chat.sessionId) return null
  const turn = lastTurn(await source.tail(found.bot.sessionId, found.bot.userId))

  // A running turn is not answered yet: an answer means this opening is an older turn's.
  if (!turn || turn.answer.length > 0) return null
  if (!(await openedByChat(turn.opening, found.chat, viewerId, source))) return null

  return { chat: found.chat, bot: found.bot, run, opening: turn.opening }
}
