// Rewinding a conversation to an earlier reply, and undoing it (MEP-1551). In the owner's 1:1 chat
// with a Bot (MEP-1787) the turns of that chat leave the Bot's own conversation in the same step.
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { withTranscriptWriteLock } from '@/lib/agent/db/transcript-write-lock'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { pauseGate } from '@/mexerica/turn-pause/admission'

import { applyToConversation, changed } from './apply'
import { cutBot, returnToBot } from './bot-cut'
import { mixed } from './bot-memory'
import { botOfChat, onlyTheirs } from './chat'
import { keptMessages, putBack, scopeOf, stateAfter, syncSearch, takeOut } from './messages'
import { agentWorking, endAgentSession } from './session'
import { conversationRewinds } from './store'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'
import type { BotCut } from './bot-cut'
import type { Rewindable } from './rules'
import type { ConversationRewind, RewindMark } from './store'

/** What is shown, and the conversation its Bot works in when that is another one. */
type Settled = { current: Rewindable; bot?: Rewindable }

const busy = () =>
  new AppError(409, 'conversation_busy', 'Wait for the current response to end, or stop it first')

/** Nothing may be running, queued or waiting on the person: each could act on what leaves. */
async function assertSettled(conversation: Rewindable, ofChat: boolean) {
  const { userId, sessionId } = conversation

  if (
    conversation.inputRequests?.some((request) => request.status === 'open') ||
    conversation.approvalCards?.some((card) => card.status === 'waiting') ||
    conversation.waitingAnswers?.length ||
    (ofChat && (await pauseGate(sessionId)))
  )
    throw new AppError(409, 'decision_pending', 'Answer or dismiss the open request first')
  if (
    (await hasQueuedTranscriptMessage(userId, sessionId)) ||
    (await computerWaitBarrier(userId, sessionId)) ||
    (await getActiveAgentRunForSession(userId, sessionId)) ||
    (await agentWorking(conversation))
  )
    throw busy()
}

const isChat = (conversation: Rewindable) => conversation.kind === 'channel'

const read = async ({ sessionId, userId, teamId }: Rewindable): Promise<Rewindable> => {
  const current = await agentConversations().findOne({ sessionId, userId, teamId })

  if (!current) throw new AppError(404, 'not_found', 'Conversation not found')

  return { ...current, teamId }
}

const botOf = async (chat: Rewindable): Promise<Rewindable> => {
  const bot = await botOfChat(chat)

  if (!bot) throw new AppError(409, 'rewind_unsupported', 'This conversation cannot be rewound')

  return bot
}

/** Runs `change` on the conversation as it is once no turn can start in it. */
async function whileSettled(
  conversation: Rewindable,
  change: (settled: Settled) => Promise<RewindMark[]>,
): Promise<RewindMark[]> {
  const chat = isChat(conversation)
  const works = chat ? await botOf(conversation) : conversation

  await assertSettled(works, chat)
  const release = await claimAgentRunForSession(works.userId, works.sessionId)

  if (!release) throw busy()
  try {
    return await withTranscriptWriteLock(works.sessionId, works.userId, async () => {
      if (!chat) return change({ current: await read(works) })

      return withTranscriptWriteLock(conversation.sessionId, conversation.userId, async () => {
        const current = await read(conversation)

        // Read again now that nothing runs: it may have become a group since.
        return change({ current, bot: await botOf(current) })
      })
    })
  } finally {
    release()
  }
}

/** Lists the cuts in the chat, which has no agent session of its own, and moves its Bot's place back. */
async function applyToChat(
  chat: Rewindable,
  bot: Rewindable,
  args: { count: number; marks: RewindMark[]; readIndex?: number },
  session: ClientSession,
) {
  const now = new Date()
  const result = await agentConversations().updateOne(
    { ...scopeOf(chat), mexericaRewoundAt: chat.mexericaRewoundAt ?? { $exists: false } },
    {
      $set: {
        mexericaRewinds: args.marks,
        mexericaRewoundAt: now,
        messageCount: args.count,
        transcriptUpdatedAt: now,
        transcriptWrittenAt: now,
        ...(args.readIndex === undefined
          ? {}
          : { [`agentReadIndex.${bot.sessionId}`]: args.readIndex }),
      },
      // Counted by position, which the next post takes again.
      $unset: { [`agentReminders.${bot.sessionId}`]: '' },
    },
    { session },
  )

  if (!result.matchedCount) throw changed()
}

type Anchor = Pick<AgentMessage, 'messageId' | 'index' | 'createdAt'>

/** Sets aside every message after `anchor`, if any, as a cut of its own that can be undone. */
async function setAside({ current, bot }: Settled, anchor: Anchor, session: ClientSession) {
  const id = randomUUID()
  const after = { index: { $gt: anchor.index } }
  const cut =
    bot && (await agentMessages().findOne({ ...scopeOf(current), ...after }, { session }))
      ? await cutBot(bot, current, anchor, id, session)
      : undefined

  if (bot && !(await onlyTheirs(current, bot, anchor.index, session))) throw mixed()
  const gone = await takeOut(current, after, id, session)
  const kept = await keptMessages(current, anchor.index, session)
  const out = stateAfter(current, kept)

  if (gone.length === 0) return { gone, kept, out, marks: [] }
  const mark: RewindMark = {
    id,
    messageId: anchor.messageId,
    at: new Date(),
    hidden: gone.length,
  }
  const readIndex = bot && current.agentReadIndex?.[bot.sessionId]

  await conversationRewinds().insertOne(
    {
      _id: id,
      ...scopeOf(current),
      teamId: current.teamId,
      anchorIndex: anchor.index,
      mark,
      aside: out,
      ...(bot && cut
        ? {
            bot: {
              sessionId: bot.sessionId,
              aside: cut.out,
              ...(cut.fromIndex === undefined ? {} : { fromIndex: cut.fromIndex }),
              ...(readIndex === undefined ? {} : { readIndex }),
            },
          }
        : {}),
    },
    { session },
  )

  return { gone, kept, out, marks: [mark], cut }
}

/** One of the Bot's replies: in a chat, its own post there. */
const isReply = (message: AgentMessage, bot?: Rewindable) =>
  bot
    ? message.metadata?.sender.type === 'agent' && message.metadata.sender.id === bot.sessionId
    : message.role === 'assistant'

/** After the change landed: no agent session keeps what left, and the search follows. */
async function followUp(
  { current, bot }: Settled,
  gone: string[],
  cut: BotCut | undefined,
  back?: ConversationRewind,
) {
  await syncSearch(current, gone, back?.anchorIndex)
  if (!bot) return endAgentSession(current)
  if (!cut?.gone.length && back?.bot?.fromIndex === undefined) return
  await endAgentSession(bot)
  await syncSearch(
    bot,
    cut?.gone ?? [],
    back?.bot?.fromIndex === undefined ? undefined : back.bot.fromIndex - 1,
  )
}

/**
 * Takes every message after `messageId`, one of the Bot's replies, out of the conversation.
 * Nothing changes when that reply is already the last message. Returns every cut not undone.
 */
export async function rewindConversation(
  conversation: Rewindable,
  messageId: string,
): Promise<RewindMark[]> {
  return whileSettled(conversation, async (settled) => {
    const { current, bot } = settled
    const before = current.mexericaRewinds ?? []
    const anchor = await agentMessages().findOne({ ...scopeOf(current), messageId })

    if (!anchor) throw new AppError(404, 'message_not_found', 'Message not found')
    if (!isReply(anchor, bot))
      throw new AppError(409, 'message_not_rewindable', 'Rewind to one of the Bot’s replies')
    let done: Awaited<ReturnType<typeof setAside>> | undefined
    let marks = before

    await withTransaction(async (session) => {
      const cut = await setAside(settled, anchor, session)

      done = cut
      marks = [...before, ...cut.marks]
      if (cut.gone.length === 0) return
      if (bot) {
        const read = current.agentReadIndex?.[bot.sessionId] ?? anchor.index

        await applyToChat(
          current,
          bot,
          { count: cut.kept.count, marks, readIndex: Math.min(read, anchor.index) },
          session,
        )
        if (cut.cut?.gone.length) await returnToBot(bot, cut.cut, undefined, session)

        return
      }
      await applyToConversation(
        current,
        { count: cut.kept.count, marks, out: cut.out, back: {} },
        session,
      )
    })

    if (!done?.gone.length) return before
    await followUp(settled, done.gone, done.cut)
    logEvent('info', 'mexerica.conversation.rewound', {
      session_id: current.sessionId,
      team_id: current.teamId,
      hidden: done.gone.length,
      ...(bot ? { bot_messages: done.cut?.gone.length ?? 0 } : {}),
    })

    return marks
  })
}

/**
 * Brings back what one cut took out, whichever it is, as long as the reply it came after is in the
 * conversation. What follows that reply now is set aside in its place, as one more cut. So every
 * message is always in the conversation or behind a cut whose reply is, and none is stranded.
 */
export async function undoRewind(
  conversation: Rewindable,
  rewindId: string,
): Promise<RewindMark[]> {
  return whileSettled(conversation, async (settled) => {
    const { current, bot } = settled
    const before = current.mexericaRewinds ?? []
    const rewind = await conversationRewinds().findOne({ _id: rewindId, ...scopeOf(current) })

    if (!rewind) throw new AppError(404, 'rewind_not_found', 'Rewind not found')
    if (rewind.undoneAt) return before
    const anchor = await agentMessages().findOne({
      ...scopeOf(current),
      messageId: rewind.mark.messageId,
      index: rewind.anchorIndex,
    })

    if (!anchor) throw changed()
    let done: Awaited<ReturnType<typeof setAside>> | undefined
    let marks = before

    await withTransaction(async (session) => {
      const cut = await setAside(settled, anchor, session)
      const back = await putBack(rewindId, current, session)

      done = cut
      marks = [...before.filter(({ id }) => id !== rewindId), ...cut.marks]

      if (bot) {
        await applyToChat(
          current,
          bot,
          { count: cut.kept.count + back, marks, readIndex: rewind.bot?.readIndex },
          session,
        )
        await returnToBot(bot, cut.cut, rewind.bot, session)
      } else
        await applyToConversation(
          current,
          { count: cut.kept.count + back, marks, out: cut.out, back: rewind.aside },
          session,
        )
      await conversationRewinds().updateOne(
        { _id: rewindId },
        { $set: { undoneAt: new Date(), aside: {}, ...(rewind.bot ? { 'bot.aside': {} } : {}) } },
        { session },
      )
    })

    await followUp(settled, done?.gone ?? [], done?.cut, rewind)
    logEvent('info', 'mexerica.conversation.rewind_undone', {
      session_id: current.sessionId,
      team_id: current.teamId,
      set_aside: done?.gone.length ?? 0,
    })

    return marks
  })
}
