// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBotChat } from '@/lib/agent/db/archive'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { frameEvent, liveTurnParts } from '@/lib/agent/live-turn'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { isReportedPlanId } from '@/lib/agent/reported-plan'
import { parsePlanUpdate } from '@/lib/claude-code-preview/plan-update'

import { botChatPlanSource, FRAMES, TAIL } from './source'

import type { BotChatPlanSource, BotRef, ChatRef } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

export { botChatPlanSource } from './source'
export type { BotChatPlanSource } from './source'

/**
 * The checklist of the Bot's running turn in one private 1:1 chat, as the chat's
 * owner may read it. A turn that ended gives nothing here: nothing the server
 * recorded ties its checklist to this chat's reply.
 */
export type BotChatPlan = { state: 'live'; items: PlanEntry[] }

/** The Bot of the viewer's own private chat with one Bot: no group, outside chat or other member. */
function privateBotOf(chat: ChatRef, viewerId: string): string | null {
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
async function isNoticeOfChat(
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

/** The messages that opened the turn a tail ends in, or null when it was answered or the tail may hide more. */
function openingOf(tail: AgentMessage[]): AgentMessage[] | null {
  // A running turn is not answered yet: an answer means this opening is an older turn's.
  if (tail.at(-1)?.role === 'assistant') return null
  let opened = tail.length

  while (tail[opened - 1]?.role === 'user') opened--
  // A tail that begins inside the opening could hide a message that is not the chat's.
  if (opened === 0 && tail.length >= TAIL) return null

  return tail.slice(opened)
}

/** The checklist an agent reported, masked again here; null when it is not a readable list. */
function reportedItems(input: unknown): PlanEntry[] | null {
  const todos = (input as { todos?: unknown } | null | undefined)?.todos

  return Array.isArray(todos) ? (parsePlanUpdate({ entries: todos })?.update.entries ?? null) : null
}

/**
 * The newest reported checklist of a run's frames. Null when the run settled, when more
 * frames exist than were read, or when anything but this chat's own notice steered it.
 */
async function itemsOfFrames(
  frames: string[],
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<PlanEntry[] | null> {
  if (frames.length >= FRAMES) return null
  for (const frame of frames) {
    const event = frameEvent(frame)

    if (event?.type !== 'data-steering') continue
    const receipt = event.data as { metadata?: unknown } | null | undefined

    if (!(await isNoticeOfChat(receipt?.metadata, chat, viewerId, source))) return null
  }
  const parts = liveTurnParts(frames) ?? []

  for (const part of parts.toReversed())
    if (part.type === 'tool' && isReportedPlanId(part.id)) return reportedItems(part.input)

  return null
}

/** What was proven in one pass: the run, the messages that opened it and its steps. */
type Proof = { streamId: string; opening: string[]; items: PlanEntry[] }

async function prove(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<Proof | null> {
  const current = await source.chat(chat.sessionId, viewerId, chat.teamId ?? '')
  const botId = current && privateBotOf(current, viewerId)
  const bot: BotRef | null =
    botId && current.teamId ? await source.bot(botId, viewerId, current.teamId) : null

  if (!current || !botId || !bot || current.teamId !== chat.teamId) return null
  const run = await source.run(bot.userId, bot.sessionId)

  // Only the owner's own turn: the run's actor is the viewer, and it answers this chat alone.
  if (!run || run.actorUserId !== viewerId) return null
  const channels = await source.runChannels(bot.userId, run)

  if (channels?.length !== 1 || channels[0] !== current.sessionId) return null
  const opening = openingOf(await source.tail(bot.sessionId, bot.userId))

  if (!opening?.length) return null
  for (const message of opening)
    if (
      message.role !== 'user' ||
      !(await isNoticeOfChat(message.metadata, current, viewerId, source))
    )
      return null
  const frames = await source.frames(bot.userId, bot.sessionId, run.streamId)
  const items = frames && (await itemsOfFrames(frames, current, viewerId, source))

  return items?.length
    ? { streamId: run.streamId, opening: opening.map((message) => message.messageId), items }
    : null
}

/**
 * What the Bot's checklist says in this private chat while its turn runs, only
 * when the turn is provably this chat's: the chat is the viewer's own 1:1 with
 * the viewer's Bot, the run is the viewer's and answers this chat alone, every
 * message that opened or steered it is the server's wake notice of this chat for
 * a post the viewer wrote, and the steps come from that same run's frames. The
 * proof is taken twice and must name the same run and opening, so a turn that changed, a chat that was
 * revoked or an origin that mixed in between gives null. Any doubt gives null.
 * What leaves is masked steps only, never the transcript.
 */
export async function botChatPlan(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource = botChatPlanSource,
): Promise<BotChatPlan | null> {
  const first = await prove(chat, viewerId, source)

  if (!first) return null
  const second = await prove(chat, viewerId, source)

  const same = second?.streamId === first.streamId && second.opening.join() === first.opening.join()

  return second && same ? { state: 'live', items: second.items } : null
}
