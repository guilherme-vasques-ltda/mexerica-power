import { isBotChat } from '@/lib/agent/db/archive'
import { guestOf } from '@/lib/agent/db/bot-guests'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { isPauseNote, pauseOfNote } from './actor'
import { readTarget } from './note-permission'
import { currentPause } from './recovery'
import { findTurnPause } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { TurnPause } from './store'

type Input = { id: string; metadata?: unknown }

const pausedBy = async (input: Input) => {
  const note = pauseOfNote(input.id)
  const metadata = parseMessageMetadata(input.metadata)

  return note?.kind === 'continue' && metadata && isPauseNote({ source: metadata.source, metadata })
    ? findTurnPause(note.pauseId)
    : null
}

/** The post of the chat a turn answers: the one that woke it, or the one its paused turn answered. */
export async function chatPostOf(inputs: readonly Input[]): Promise<string | undefined> {
  const [input, ...others] = inputs

  if (!input || others.length > 0) return undefined
  const metadata = parseMessageMetadata(input.metadata)

  return metadata?.sender.id.startsWith(CHANNEL_SENDER_PREFIX)
    ? metadata.channelPost?.id
    : (await pausedBy(input))?.chatPostId
}

/**
 * What a turn started by Continue goes on answering: the same post, in the same chat, and only for
 * the owner who pressed the button in their own chat with the Bot. Whoever reads it still checks the post itself.
 */
export async function continuedChatPost(
  turn: { sessionId: string; userId: string; actorUserId?: string },
  inputs: readonly Input[],
): Promise<{ channelId: string; messageId: string } | undefined> {
  const [input, ...others] = inputs

  if (!input || others.length > 0 || (turn.actorUserId ?? turn.userId) !== turn.userId)
    return undefined
  const pause = await pausedBy(input)

  if (
    pause?.sessionId !== turn.sessionId ||
    pause.settledBy !== turn.userId ||
    !pause.channelId ||
    !pause.chatPostId
  )
    return undefined
  const room = await agentConversations().findOne({
    sessionId: pause.channelId,
    userId: turn.userId,
  })

  return room && isBotChat(room)
    ? { channelId: pause.channelId, messageId: pause.chatPostId }
    : undefined
}

export type ChatPause = { pause: TurnPause; botName: string; canDecide: boolean }

/** A Bot whose answers here wait on a pause of another chat. It says neither which nor why. */
export type AwayBot = { sessionId: string; botName: string }

/**
 * The open pauses of the turns that answered this chat, and whether this person may decide each.
 * One of another chat is only told as `away`, to who cannot decide it: their message waits for it.
 */
export async function pausesOfChat(
  channel: Pick<AgentConversation, 'sessionId' | 'agentSessionIds' | 'guestAgentIds'>,
  asking: { userId: string; teamId: string; human: boolean },
): Promise<{ here: ChatPause[]; away: AwayBot[] }> {
  const found = await Promise.all(
    (channel.agentSessionIds ?? []).map(async (sessionId) => {
      const pause = await currentPause(sessionId)

      if (pause?.status !== 'paused') return null
      const bot = await agentConversations().findOne({ sessionId }, { projection: { title: 1 } })

      return {
        pause,
        botName: bot?.title ?? '',
        canDecide:
          asking.human && (await readTarget(sessionId, asking.userId, asking.teamId)) !== null,
      }
    }),
  )
  const pauses = found.filter((entry) => entry !== null)
  const isHere = ({ pause }: ChatPause) => pause.channelId === channel.sessionId
  // A guest's turns never wait for a pause.
  const waits = ({ pause, canDecide }: ChatPause) =>
    !canDecide && !guestOf(channel, pause.sessionId)

  return {
    here: pauses.filter(isHere),
    away: pauses
      .filter((entry) => !isHere(entry) && waits(entry))
      .map(({ pause, botName }) => ({ sessionId: pause.sessionId, botName })),
  }
}
