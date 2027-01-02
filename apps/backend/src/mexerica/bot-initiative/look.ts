// One look of a Bot at its own work (MEP-1769): most end without a model call, and a message is only
// ever text in the person's private chat with that Bot.
import { stableId } from '@/lib/agent/bot-import/greeting'
import { hasChannelPost, postChannelMessage } from '@/lib/agent/channel-chat'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { localDay } from '@/mexerica/berga/brief-policy'
import { readPreferences } from '@/mexerica/berga/brief-store'
import { isBerga } from '@/mexerica/berga/marker'
import { internalBot } from '@/mexerica/drive/turn-audience'
import { silencedUntilOf } from '@/mexerica/silence/store'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { nextFact } from './facts'
import { mayStart } from './policy'
import { askWords, speakPrompt } from './speak'
import {
  claimOutreach,
  clearUnanswered,
  countAsk,
  dropMessage,
  holdMessage,
  outreachOn,
  readInitiative,
  recordDecision,
  release,
  settleMessage,
  turnOff,
} from './store'

import type { Candidate } from './facts'
import type { InitiativeVerdict } from './policy'
import type { Words } from './speak'
import type { Initiative, InitiativeChoice } from './store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const CHAT_LINES = 6
const LINE_CHARS = 300

export type LookDeps = {
  now: () => Date
  ask: (scope: { teamId: string; userId: string }, prompt: string) => Promise<Words>
}
export const liveLook: LookDeps = { now: () => new Date(), ask: askWords }

type Room = { bot: AgentConversation; chat: AgentConversation }

/** The Bot and its owner's private chat, or none when it may not speak there any more. */
export async function roomOf(row: InitiativeChoice): Promise<Room | undefined> {
  const chatId = await ownerBotChat(row.botId, row.userId)

  if (!chatId || !(await getTeamMembership(row.userId, row.teamId))) return undefined
  if (await accountDeletionRequested(row.userId)) return undefined
  const owned = { teamId: row.teamId, userId: row.userId, sessionId: row.botId }

  if (!(await internalBot(owned, chatId))) return undefined
  const [bot, chat] = await Promise.all([
    getConversationBySessionId(row.botId),
    getConversationBySessionId(chatId),
  ])

  return bot && chat && !isBerga(bot) ? { bot, chat } : undefined
}

const textOf = (message: AgentMessage) =>
  message.parts
    .flatMap((part) => {
      const { type, text } = part as { type?: string; text?: unknown }

      return type === 'text' && typeof text === 'string' ? [text] : []
    })
    .join(' ')
    .slice(0, LINE_CHARS)

async function recentChat({ chat }: Room) {
  const rows = await agentMessages()
    .find({ sessionId: chat.sessionId, userId: chat.userId })
    .sort({ index: -1 })
    .limit(CHAT_LINES)
    .toArray()

  return rows.reverse()
}

const answeredSince = async (row: Initiative, { chat }: Room) =>
  Boolean(
    row.lastSpokenAt &&
    (await agentMessages().findOne(
      {
        sessionId: chat.sessionId,
        userId: chat.userId,
        createdAt: { $gt: row.lastSpokenAt },
        'metadata.sender.type': 'user',
        'metadata.sender.id': row.userId,
      },
      { projection: { _id: 1 } },
    )),
  )

async function verdict(row: Initiative, now: Date): Promise<InitiativeVerdict> {
  const [{ preferences }, silencedUntil, personToday] = await Promise.all([
    readPreferences(row),
    silencedUntilOf(row.userId, now),
    outreachOn(row.userId, localDay(now, row.timeZone)),
  ])

  return mayStart({ state: row, person: preferences, silencedUntil, personToday, now })
}

async function publish(claimed: Initiative, fact: Candidate, words: Words, now: Date) {
  // The model took a while: someone may have joined the chat, the Bot been archived or made public, or
  // the person changed the quiet hours.
  const [room, row] = await Promise.all([roomOf(claimed), readInitiative(claimed)])

  if (!room || !row || row.leaseId !== claimed.leaseId) return false
  const day = localDay(now, row.timeZone)
  const postId = stableId(`bot-initiative:${row._id}:${fact.key}`)

  // Quiet hours may have begun meanwhile, or the person silenced their notices.
  if ((await verdict({ ...row, asksToday: 0 }, now)).act !== 'look') return false
  if (!(await nextFact(row, room, now, fact))) return false
  const pending = { postId, fact: fact.key, kind: fact.kind, reason: words.reason, day }

  // Counted only for a choice still kept: an account erased meanwhile gets no new count.
  if (!(await holdMessage(row, pending))) return false
  if (!(await claimOutreach(row.userId, day, postId, now))) {
    await dropMessage(row, postId)

    return false
  }
  const posted = await postChannelMessage(
    room.chat,
    {
      id: postId,
      text: words.message ?? '',
      metadata: {
        version: 1,
        sender: {
          type: 'agent',
          id: room.bot.sessionId,
          displayName: room.bot.title || 'Mexerica agent',
          ...(room.bot.agentRuntime ? { agentRuntime: room.bot.agentRuntime } : {}),
        },
        source: 'agent.thread',
        sourceSessionId: room.bot.sessionId,
        sentAt: now.toISOString(),
        initiative: { reason: words.reason },
      },
    },
    room.bot.sessionId,
  )

  await settleMessage({ ...row, day, pending }, posted, now)

  return true
}

async function think(row: Initiative, room: Room, fact: Candidate, deps: LookDeps): Promise<Words> {
  const chat = (await recentChat(room)).map(textOf).filter(Boolean)
  const locale = room.bot.metadata?.locale ?? 'en-US'

  return await deps.ask(
    { teamId: row.teamId, userId: row.userId },
    speakPrompt({
      name: room.bot.title,
      locale,
      fact,
      chat,
      now: deps.now(),
      timeZone: row.timeZone,
    }),
  )
}

/** Facts whose check failed let any other go first, so they cannot keep the others waiting. */
async function pickFact(row: Initiative, room: Room, now: Date) {
  const { failedFacts = [], seen = [] } = row
  const other = await nextFact({ ...row, seen: [...seen, ...failedFacts] }, room, now)

  return other ?? (failedFacts.length ? await nextFact(row, room, now) : undefined)
}

async function consider(row: Initiative, room: Room, fact: Candidate, deps: LookDeps) {
  const now = deps.now()
  const day = localDay(now, row.timeZone)
  const decide = (result: 'quiet' | 'failed', reason?: string) =>
    recordDecision(
      row,
      { at: now, result, kind: fact.kind, ...(reason ? { reason } : {}) },
      fact.key,
    )

  if (!(await countAsk(row, day))) return
  let words: Words

  try {
    words = await think(row, room, fact, deps)
  } catch (error) {
    logError('mexerica.bot_initiative.ask_failed', error, { session_id: row.botId })
    await decide('failed')

    return
  }

  if (!words.speak) return await decide('quiet', words.reason)
  // Its reason was to speak, and no longer holds.
  if (!(await publish(row, fact, words, deps.now()))) await decide('quiet')
}

export type Rehearsal =
  | { result: 'nothing' | 'limit' | 'unavailable' }
  | { result: 'quiet'; reason: string }
  | { result: 'speak'; reason: string; message: string }

/** What the Bot would say now, for the person who asked to see it. Nothing is sent. */
export async function rehearse(row: Initiative, deps: LookDeps = liveLook): Promise<Rehearsal> {
  const now = deps.now()
  const room = await roomOf(row)

  if (!room) return { result: 'unavailable' }
  const fact = await pickFact(row, room, now)

  if (!fact) return { result: 'nothing' }
  if (!(await countAsk(row, localDay(now, row.timeZone), true))) return { result: 'limit' }
  const { speak, message, reason } = await think(row, room, fact, deps)

  return speak && message ? { result: 'speak', reason, message } : { result: 'quiet', reason }
}

/** Looks once for the Bot this server claimed, and hands it back. */
export async function look(claimed: Initiative, deps: LookDeps = liveLook): Promise<void> {
  const now = deps.now()
  const room = await roomOf(claimed)

  if (!room) return await release(claimed, now)
  // A server stopped between posting a message and counting it: counted now, never sent again.
  if (claimed.pending) {
    const { chat } = room

    await settleMessage(
      claimed,
      await hasChannelPost(chat.sessionId, chat.userId, claimed.pending.postId),
      now,
    )

    return await release(claimed, now)
  }
  const answered = (claimed.unanswered ?? 0) > 0 && (await answeredSince(claimed, room))

  if (answered) await clearUnanswered(claimed)
  const row = answered ? { ...claimed, unanswered: 0 } : claimed
  const { act } = await verdict(row, now)

  if (act === 'turn_off') return await turnOff(row, now)
  if (act === 'look') {
    const [running] = await getActiveAgentRunsForSessions([room.bot])
    const fact = running ? undefined : await pickFact(row, room, now)

    if (fact) await consider(row, room, fact, deps)
  }
  await release(claimed, now)
}
