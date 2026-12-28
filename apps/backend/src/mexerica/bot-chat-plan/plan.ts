// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { frameEvent, liveTurnParts } from '@/lib/agent/live-turn'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { isReportedPlanId, isReportedPlanPart } from '@/lib/agent/reported-plan'

import {
  chatOf,
  lastTurn,
  openedByChat,
  reportedPlan,
  runningOrigin,
  steeredByChat,
} from './origin'
import { botChatPlanSource, FRAMES } from './source'

import type { BotChatPlanSource, ChatRef, Reply } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanReport } from '@/lib/claude-code-preview/plan-update'

/**
 * The checklist of the Bot's turn in one private 1:1 chat, as the chat's owner may read it:
 * while the turn runs, or once it ended with `after`, the Bot's own post in the chat that the
 * server stamped with that turn.
 */
export type BotChatPlan = ({ state: 'live' } | { state: 'ended'; after: string }) & {
  items: PlanReport['entries']
  partial?: boolean
}

/** What was proven in one pass: which turn, what opened it, and its steps. */
type Proof = { turn: string; opening: string[]; plan: PlanReport; after?: string }

/**
 * The newest reported checklist of a run's frames. Null when the run settled, when more
 * frames exist than were read, or when anything but this chat's own notice steered it.
 */
async function itemsOfFrames(
  frames: string[],
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<PlanReport | null> {
  if (frames.length >= FRAMES) return null
  const receipts = frames.flatMap((frame) => {
    const event = frameEvent(frame)

    return event?.type === 'data-steering' ? [event.data] : []
  })

  if (!(await steeredByChat(receipts, chat, viewerId, source))) return null
  const parts = liveTurnParts(frames) ?? []

  for (const part of parts.toReversed())
    if (part.type === 'tool' && isReportedPlanId(part.id)) return reportedPlan(part.input)

  return null
}

async function proveLive(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<Proof | null> {
  const origin = await runningOrigin(chat, viewerId, source)
  const frames =
    origin && (await source.frames(origin.bot.userId, origin.bot.sessionId, origin.run.streamId))
  const plan = frames && (await itemsOfFrames(frames, origin.chat, viewerId, source))

  return origin && plan?.entries.length
    ? {
        turn: origin.run.streamId,
        opening: origin.opening.map((message) => message.messageId),
        plan,
      }
    : null
}

/** The last reported checklist of a turn's persisted answer, and whether only this chat steered it. */
async function answerItems(
  answer: AgentMessage[],
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<PlanReport | null> {
  const parts = answer.flatMap((message) => message.parts as { type?: string; data?: unknown }[])
  const receipts = parts.flatMap((part) => (part.type === 'data-steering' ? [part.data] : []))

  if (!(await steeredByChat(receipts, chat, viewerId, source))) return null
  const plan = parts.findLast((part) => isReportedPlanPart(part))

  return plan ? reportedPlan((plan as { input?: unknown }).input) : null
}

/** The one post of the Bot's own that the server stamped with the turn that opened with these messages. */
function ownReply(replies: Reply[], botId: string): Reply | null {
  const only = replies[0]
  const metadata = only ? parseMessageMetadata(only.metadata) : null

  return only &&
    replies.length === 1 &&
    metadata?.source === 'agent.thread' &&
    metadata.sender.type === 'agent' &&
    metadata.sender.id === botId &&
    metadata.sourceSessionId === botId &&
    !metadata.cliTokenId &&
    only.botReplyTurn?.botSessionId === botId
    ? only
    : null
}

async function proveEnded(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource,
): Promise<Proof | null> {
  const found = await chatOf(chat, viewerId, source)

  if (!found || (await source.run(found.bot.userId, found.bot.sessionId))) return null
  const turn = lastTurn(await source.tail(found.bot.sessionId, found.bot.userId))

  if (!turn?.answer.length || turn.answer.some((message) => message.turnOrigin)) return null
  if (!(await openedByChat(turn.opening, found.chat, viewerId, source))) return null
  const plan = await answerItems(turn.answer, found.chat, viewerId, source)
  const opening = turn.opening.map((message) => message.messageId)
  const reply = ownReply(
    await source.replies(found.chat.sessionId, viewerId, found.botId, opening),
    found.botId,
  )

  return plan?.entries.length && reply
    ? { turn: reply.botReplyTurn!.turnKey, opening, plan, after: reply.messageId }
    : null
}

const sameProof = (a: Proof, b: Proof) =>
  a.turn === b.turn && a.after === b.after && a.opening.join() === b.opening.join()

/**
 * What the Bot's checklist says in this private chat, only when the turn is provably this
 * chat's: the chat is the viewer's own 1:1 with the viewer's Bot, every message that opened
 * or steered the turn is the server's wake notice of this chat for a post the viewer wrote,
 * and the steps come from that same turn: the running run's frames, or the answer that follows
 * those exact opening messages once the Bot's own reply post carries the server's stamp of
 * them (one post, or none: any other count, a stamp from another turn or none give null). The
 * proof is taken twice and must name the same turn and opening, so a turn that changed, a chat
 * that was revoked or an origin that mixed in between gives null. What leaves is masked steps
 * and the id of that one post, never the transcript.
 */
export async function botChatPlan(
  chat: ChatRef,
  viewerId: string,
  source: BotChatPlanSource = botChatPlanSource,
): Promise<BotChatPlan | null> {
  const prove = async () =>
    (await proveLive(chat, viewerId, source)) ?? (await proveEnded(chat, viewerId, source))
  const first = await prove()
  const second = first && (await prove())

  if (!first || !second || !sameProof(first, second)) return null

  const { entries: items, partial } = second.plan
  const checklist = { items, ...(partial === undefined ? {} : { partial }) }

  return second.after
    ? { state: 'ended', after: second.after, ...checklist }
    : { state: 'live', ...checklist }
}
