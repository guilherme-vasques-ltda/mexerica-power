// MEP-1787: the pause in a Bot's own chat and in a group. Those posts go to the chat, not to the Bot,
// so what the app announced is kept on the post, and the turn the post woke reads it there. It
// outlasts a restart and a notice that waited in the queue, and no app has to announce it twice.
import { isBotChat } from '@/lib/agent/db/archive'
import { guestOf } from '@/lib/agent/db/bot-guests'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'

import { isPauseNote, pauseOfNote } from './actor'
import { readTarget } from './note-permission'
import { currentPause } from './recovery'
import { findTurnPause } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { TurnPause } from './store'

/** Whether the app that sent this post says it draws the card. */
export const announcesTurnPause = (body: Record<string, unknown>): boolean =>
  (body.clientCapabilities as { turnPause?: unknown } | null | undefined)?.turnPause === true

type Room = Pick<AgentConversation, 'sessionId' | 'userId'>

/** Keeps on a person's post that the app it was typed in draws the card. Never stops the post. */
export async function stampPauseClient(
  channel: Room,
  post: { id: string; signedIn?: boolean; turnPause?: boolean },
): Promise<void> {
  if (!post.signedIn || !post.turnPause) return
  await agentMessages()
    .updateOne(
      { sessionId: channel.sessionId, userId: channel.userId, messageId: post.id },
      { $set: { turnPauseClient: true } },
    )
    .catch((error: unknown) => {
      logError('agent.turn_pause.stamp_failed', error, { session_id: channel.sessionId })
    })
}

/**
 * Whether the turn answers one chat of the app whose last person to write did so in an app that
 * draws the card. A Bot's post wakes another Bot too, so the person is looked for, not the newest
 * post. Slack and Telegram chats stay outside the pause, and a failed read pauses nothing.
 */
export async function chatDrawsCard(channelIds: readonly string[] = []): Promise<boolean> {
  const [channelId, ...others] = channelIds

  if (!channelId || others.length > 0) return false
  try {
    const channel = await agentConversations().findOne(
      { sessionId: channelId, kind: 'channel', external: { $exists: false } },
      { projection: { userId: 1 } },
    )

    if (!channel) return false
    const last = await agentMessages().findOne(
      { sessionId: channelId, userId: channel.userId, 'metadata.sender.type': 'user' },
      { sort: { index: -1 }, projection: { turnPauseClient: 1 } },
    )

    return (last as { turnPauseClient?: unknown } | null)?.turnPauseClient === true
  } catch (error) {
    logError('agent.turn_pause.chat_lookup_failed', error, { session_id: channelId })

    return false
  }
}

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
