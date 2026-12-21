// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBotChat } from '@/lib/agent/db/archive'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { getLiveTurn } from '@/lib/agent/live-turn'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { isReportedPlanId, isReportedPlanPart } from '@/lib/agent/reported-plan'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { parsePlanUpdate } from '@/lib/claude-code-preview/plan-update'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { LiveTurn } from '@/lib/agent/live-turn'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

/**
 * The checklist of the Bot's turn in one private 1:1 chat, as the chat's owner
 * may read it. `after` is the Bot's own post in the chat that an ended turn's
 * checklist goes under.
 */
export type BotChatPlan =
  { state: 'live'; items: PlanEntry[] } | { state: 'ended'; items: PlanEntry[]; after: string }

/** How many of the Bot session's last messages hold the latest turn and what opened it. */
const TAIL = 12

type ChatRef = Pick<
  AgentConversation,
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'kind'
  | 'group'
  | 'external'
  | 'externalBotDirectLink'
  | 'externalBotPrivateRoom'
  | 'agentSessionIds'
  | 'participantIds'
>
type BotRef = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>
type Run = { streamId: string; channelIds?: string[] }

export type BotChatPlanSource = {
  bot: (sessionId: string, userId: string, teamId: string) => Promise<BotRef | null>
  tail: (sessionId: string, userId: string) => Promise<AgentMessage[]>
  post: (channelId: string, userId: string, messageId: string) => Promise<AgentMessage | null>
  botPost: (chat: ChatRef, botId: string, from: Date, to: Date) => Promise<string | null>
  run: (userId: string, sessionId: string) => Promise<Run | null>
  runChannels: (userId: string, run: Run) => Promise<string[] | null>
  live: (userId: string, sessionId: string) => Promise<LiveTurn | null>
}

export const botChatPlanSource: BotChatPlanSource = {
  bot: (sessionId, userId, teamId) =>
    agentConversations().findOne(
      { sessionId, userId, teamId, kind: { $exists: false } },
      { projection: { sessionId: 1, userId: 1, teamId: 1 } },
    ),
  tail: async (sessionId, userId) =>
    (
      await agentMessages().find({ sessionId, userId }).sort({ index: -1 }).limit(TAIL).toArray()
    ).reverse(),
  post: (channelId, userId, messageId) =>
    agentMessages().findOne({ sessionId: channelId, userId, messageId }),
  botPost: async (chat, botId, from, to) =>
    (
      await agentMessages().findOne(
        {
          sessionId: chat.sessionId,
          userId: chat.userId,
          createdAt: { $gte: from, $lte: to },
          'metadata.source': 'agent.thread',
          'metadata.sender.type': 'agent',
          'metadata.sender.id': botId,
          'metadata.sourceSessionId': botId,
          'metadata.cliTokenId': { $exists: false },
        },
        { sort: { index: -1 }, projection: { messageId: 1 } },
      )
    )?.messageId ?? null,
  run: (userId, sessionId) => activeRunForSession(userId, sessionId),
  runChannels: (userId, run) => liveChannels(userId, run),
  live: getLiveTurn,
}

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
 * Whether a message of the Bot's session is the wake notice the server wrote
 * for this chat, bringing a post the viewer wrote in it. The notice's sender,
 * link and post are the server's own record, not words anyone typed.
 */
async function isNoticeOfChat(
  message: AgentMessage,
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<boolean> {
  const metadata = message.role === 'user' ? parseMessageMetadata(message.metadata) : undefined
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
function lastTurn(tail: AgentMessage[]) {
  let answered = tail.length

  while (tail[answered - 1]?.role === 'assistant') answered--
  let opened = answered

  while (tail[opened - 1]?.role === 'user') opened--
  // A tail that begins inside the opening could hide a message that is not the chat's.
  if (opened === 0 && tail.length >= TAIL) return null

  return { opening: tail.slice(opened, answered), answer: tail.slice(answered) }
}

/** The checklist an agent reported, masked again here; null when it is not a readable list. */
function reportedItems(input: unknown): PlanEntry[] | null {
  const todos = (input as { todos?: unknown } | null | undefined)?.todos

  return Array.isArray(todos) ? (parsePlanUpdate({ entries: todos })?.update.entries ?? null) : null
}

function endedItems(answer: AgentMessage[]): PlanEntry[] | null {
  for (const message of [...answer].reverse())
    for (const part of [...message.parts].reverse())
      if (isReportedPlanPart(part)) return reportedItems((part as { input?: unknown }).input)

  return null
}

function liveItems(turn: LiveTurn): PlanEntry[] | null {
  for (const part of [...turn.parts].reverse())
    if (part.type === 'tool' && isReportedPlanId(part.id)) return reportedItems(part.input)

  return null
}

type Turn = { opening: AgentMessage[]; answer: AgentMessage[] }

/** The Bot's latest turn, only when every message that opened it is this chat's own wake notice. */
async function ownTurn(
  chat: ChatRef,
  viewerId: string,
  bot: BotRef,
  source: BotChatPlanSource,
): Promise<Turn | null> {
  const turn = lastTurn(await source.tail(bot.sessionId, bot.userId))

  if (!turn || turn.opening.length === 0) return null
  for (const message of turn.opening)
    if (!(await isNoticeOfChat(message, chat, viewerId, source))) return null

  return turn
}

async function liveOf(
  chat: ChatRef,
  bot: BotRef,
  run: Run,
  source: BotChatPlanSource,
): Promise<BotChatPlan | null> {
  const channels = await source.runChannels(bot.userId, run)

  if (channels?.length !== 1 || channels[0] !== chat.sessionId) return null
  const live = await source.live(bot.userId, bot.sessionId)
  const items = live && liveItems(live)

  return items?.length ? { state: 'live', items } : null
}

async function endedOf(
  chat: ChatRef,
  botId: string,
  { opening, answer }: Turn,
  source: BotChatPlanSource,
): Promise<BotChatPlan | null> {
  const items = answer.some((message) => message.turnOrigin) ? null : endedItems(answer)
  const from = opening[0]?.createdAt
  const to = answer.at(-1)?.createdAt

  if (!items?.length || !from || !to) return null
  const after = await source.botPost(chat, botId, from, to)

  return after ? { state: 'ended', items, after } : null
}

/**
 * What the Bot's checklist says in this private chat, only when the turn is
 * provably this chat's: the chat is the viewer's own 1:1 with the viewer's Bot,
 * and the turn was opened by the server's wake notice of this chat for a post
 * the viewer wrote (and, while it runs, the run answers this chat alone). Any
 * other origin, a group, an outside chat, another session or no proof gives
 * null. What leaves is masked steps only, never the transcript.
 */
export async function botChatPlan(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource = botChatPlanSource,
): Promise<BotChatPlan | null> {
  const botId = privateBotOf(chat, viewerId)
  const bot = botId && chat.teamId ? await source.bot(botId, viewerId, chat.teamId) : null
  const turn = botId && bot ? await ownTurn(chat, viewerId, bot, source) : null

  if (!botId || !bot || !turn) return null
  const run = await source.run(bot.userId, bot.sessionId)

  return run ? liveOf(chat, bot, run, source) : endedOf(chat, botId, turn, source)
}
