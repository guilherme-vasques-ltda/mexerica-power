// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { logError } from '@/lib/observability'
import { groupBotWakeAllowed } from '@/mexerica/group-bot-pause/state'
import { mayReadChrome } from '@/mexerica/chrome-extension/model-lock'
import { wokenBy } from '@/mexerica/own-request/woken-by'
import { noticeAsk } from '@/mexerica/own-request/channel'

import { channelPage, POSTS_BYTES } from './channel-wake-page'
import { newestPost } from './channel-newest-post'
import { postedSince } from './channel-unanswered'
import { guestChat } from './db/bot-guests'
import { markChannelRead, unmarkChannelRead } from './db/channel-cursor'
import {
  CHANNEL_SENDER_PREFIX,
  channelNotice,
  noticeChannelId,
  SLACK_CHANNEL_SENDER_PREFIX,
} from './db/channel-notes'
import { readChannelMessages } from './db/channels'
import { agentConversations } from './db/shared'
import { liveChannels } from './live-channels'
import { systemSender } from './message-metadata'
import {
  listPendingUserMessages,
  requeuePendingAtHead,
  takePendingUserMessages,
} from './pending-queue'
import { lastTurnTooLong } from './reply-failed'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'

/** Who a channel's wake notice is from: the channel, never a person. */
export const channelNoticeSender = (
  teamId: string,
  channel: Pick<AgentConversation, 'sessionId' | 'external'>,
  displayName: string,
): MessageMetadata =>
  channel.external
    ? systemSender(`${SLACK_CHANNEL_SENDER_PREFIX}${channel.sessionId}`, displayName)
    : systemSender(
        `${CHANNEL_SENDER_PREFIX}${channel.sessionId}`,
        displayName,
        `/teams/${teamId}/agent/${channel.sessionId}`,
      )

/** OpenAB's code for a steer the agent did not acknowledge in time: delivery unknown. */
const STEER_UNACKNOWLEDGED = -32001

/**
 * Steers the agent's running turn with the notice and the posts it has not
 * read, through the composer's steer. Only a turn its owner runs takes it, as
 * the composer lets only a turn's actor steer. False when there is no such
 * turn or the runtime cannot take it: the notice then queues.
 */
export async function steerRunningTurn(
  agent: AgentConversation,
  channel: Pick<AgentConversation, 'sessionId' | 'external'>,
  metadata: MessageMetadata,
) {
  const [{ addRunChannels }, { activeRunForSession }, { steerConversationRuntime }, ownerTyped] =
    await Promise.all([
      import('@/lib/agent/run-store'),
      import('@/lib/agent/run-admission'),
      import('@/lib/claude-code-preview/session-execution-state'),
      import('@/mexerica/owner-typed'),
    ])
  const active = await activeRunForSession(agent.userId, agent.sessionId).catch(() => null)

  if (!active || active.actorUserId !== agent.userId) return false
  // Never steer a different audience into an already running private turn.
  const channels = await liveChannels(agent.userId, active).catch(() => null)

  if (channels?.length !== 1 || channels[0] !== channel.sessionId) return false
  const notice = { source: 'agent.resource', metadata, renderedText: channelNotice(channel) }
  const { messages, markRead } = await withChannelPosts(agent.sessionId, agent.userId, [notice])

  // Already read, during the very turn it would steer.
  if (!messages[0]) return true
  // Reading posts can outlive a turn. Never deliver them into its replacement.
  const current = await activeRunForSession(agent.userId, agent.sessionId).catch(() => null)

  if (current?.streamId !== active.streamId || current.actorUserId !== agent.userId) return false
  // Its model may not get this: the notice waits for a turn of its own, which says so.
  if (!(await mayReadChrome(agent.sessionId, [channel.sessionId]))) return false
  await ownerTyped.insertedUnsigned(agent.sessionId, channel.sessionId)
  try {
    const steer = {
      text: messages[0].renderedText,
      userId: agent.userId,
      metadata: messages[0].metadata,
      expectedTurnKey: agent.claudeCodePreviewContext?.activeTurnKey,
    }

    await steerConversationRuntime(agent, steer, randomUUID())
  } catch (error) {
    if (!(error instanceof OpenAbRpcError && error.code === STEER_UNACKNOWLEDGED)) return false
  }
  await addRunChannels(agent.userId, active.streamId, [channel.sessionId])
  await markRead()

  return true
}

/** How long a queued notice keeps trying to reach the turn it waits behind. */
export const QUEUED_NOTICE_STEER = { attempts: 15, delayMs: 2_000 }

/**
 * A person's post whose notice queued behind a turn that could not take a
 * steer yet (it was still starting) must not wait for that whole turn to end.
 * Like a waiting message the composer steers, the notice leaves the queue,
 * steers, and goes back to the front if the turn still refuses it. Once no turn
 * runs, the queue starts it as its own turn: on that turn's release, or on the
 * backstop sweep if the turn ended while the notice was off the queue. A give-up
 * here is no release, so a queue waiting out a refusal keeps waiting (#4164).
 */
export function steerQueuedNotice(
  agent: AgentConversation,
  channel: Pick<AgentConversation, 'sessionId' | 'external'>,
  metadata: MessageMetadata,
  noticeId: string,
) {
  // The notice stays queued, so a failure here only leaves it to the turn's end.
  retrySteer(agent, channel, metadata, noticeId).catch((error: unknown) => {
    logError('agent.channel.steer_failed', error, {
      channel_id: channel.sessionId,
      session_id: agent.sessionId,
    })
  })
}

async function retrySteer(
  agent: AgentConversation,
  channel: Pick<AgentConversation, 'sessionId' | 'external'>,
  metadata: MessageMetadata,
  noticeId: string,
) {
  const { userId, sessionId } = agent

  for (let attempt = 0; attempt < QUEUED_NOTICE_STEER.attempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, QUEUED_NOTICE_STEER.delayMs))
    const waiting = (await listPendingUserMessages(userId, sessionId)).find(
      (message) => message.id === noticeId,
    )
    // A turn took it, or another attempt holds it.
    const [notice] = waiting ? await takePendingUserMessages(userId, sessionId, [waiting]) : []

    if (!notice) return
    let delivered = false

    try {
      delivered = await steerRunningTurn(agent, channel, metadata)
      if (delivered) return
    } finally {
      if (!delivered) await requeuePendingAtHead(userId, sessionId, [notice])
    }
  }
}

/** The channel a message is the wake notice of, if it is one. */
export const channelIdOf = (message: { source?: string; metadata?: MessageMetadata }) =>
  message.source === 'agent.resource' ? noticeChannelId(message.metadata?.sender?.id) : undefined

/**
 * Puts what a channel notice is about into it: the posts the agent has not read,
 * so it answers what was said rather than relying on it to call channel_read.
 * Nothing is marked read until `markRead`, as the turn is handed over, so
 * channel_read in that turn goes on from the posts it was shown. A refused or
 * failed turn takes that back, and delivers the same posts again. A notice with nothing to show (the agent caught up during the
 * turn it waited behind) is dropped.
 */
export async function withChannelPosts<
  M extends { source?: string; metadata?: MessageMetadata; renderedText: string },
>(agentSessionId: string, ownerId: string, messages: M[]) {
  const kept: M[] = []
  const shown = new Set<string>()
  const room = POSTS_BYTES / messages.filter(channelIdOf).length
  const read: {
    channel: AgentConversation
    from: number | undefined
    upTo: number
    count: number
    hasUploads: boolean
  }[] = []

  for (const message of messages) {
    const channelId = wokenBy(message)

    if (!channelId) {
      kept.push(message)
      continue
    }
    const channel = await agentConversations().findOne({ sessionId: channelId })

    if (!channel) {
      // A bridge notice can still tell its runtime to read the external conversation.
      if (message.metadata?.sender.id.startsWith(SLACK_CHANNEL_SENDER_PREFIX)) kept.push(message)
      continue
    }
    if (channel.archivedAt || !channel.agentSessionIds?.includes(agentSessionId)) continue
    if (lastTurnTooLong(channel, agentSessionId)) continue
    if (!groupBotWakeAllowed(channel, agentSessionId, message.metadata?.groupPauseVersion)) continue
    // Reminder text is already assembled when queued.
    if (!channelIdOf(message)) {
      kept.push(message)
      continue
    }
    // A chat it is only a guest in never reaches its own turn, whenever the notice was queued (MEP-207).
    if (guestChat(channel, agentSessionId, ownerId)) continue
    // A requeued notice and a newer one of its chat show the same posts: once is enough (MEP-2856).
    if (shown.has(channelId)) continue
    const startsQuestionChain: string[] = []
    const page = await readChannelMessages(
      channel,
      agentSessionId,
      ownerId,
      true,
      undefined,
      false,
      (ids) => {
        startsQuestionChain.push(...ids)
      },
    )

    if (page.messages.length === 0) continue
    shown.add(channelId)
    if (page.upTo !== undefined)
      read.push({
        channel,
        from: channel.agentReadIndex?.[agentSessionId],
        upTo: page.upTo,
        count: channel.messageCount,
        hasUploads: page.messages.some((post) => post.uploads),
      })
    const channelPost = message.metadata && (await newestPost(channel, page))
    const asked = message.metadata && (await noticeAsk(channel, page, ownerId))

    kept.push({
      ...message,
      // What people see of it: the newest post, as the agent got it.
      ...(message.metadata
        ? {
            metadata: {
              ...message.metadata,
              ...(channelPost ? { channelPost, ...asked } : {}),
              ...(startsQuestionChain.length ? { startsQuestionChain } : {}),
            },
          }
        : {}),
      // From the bare notice, so a requeued one does not carry its posts twice.
      renderedText: `${channelNotice(channel)}\n\n${channelPage(page, room)}`,
    })
  }

  return {
    messages: kept,
    /**
     * Marks the posts read; what it returns takes that back. Given the messages
     * of a turn a restart or a refusal cut off, it leaves read each channel the
     * agent posted in since, as that came after its answer (#5554), and returns
     * those messages without that channel's wake. A channel it cannot look in
     * counts as unanswered, so its wake is asked again rather than lost. A page
     * containing an attachment retries: a later post alone does not prove the
     * attachment was answered.
     */
    markRead: async () => {
      for (const { channel, upTo } of read)
        await markChannelRead(channel.sessionId, agentSessionId, upTo)

      return async (cutOff: M[] = [], keepRead = false) => {
        const answered = new Set<string>()

        for (const { channel, from, upTo, count, hasUploads } of read)
          if (
            !hasUploads &&
            cutOff.length > 0 &&
            (await answeredSince(channel, agentSessionId, count))
          )
            answered.add(channel.sessionId)
          else if (!keepRead) await unmarkChannelRead(channel.sessionId, agentSessionId, from, upTo)

        return cutOff.filter((message) => !answered.has(channelIdOf(message) ?? ''))
      }
    },
  }
}

/** postedSince, where a failed lookup counts as no answer. */
async function answeredSince(
  channel: AgentConversation,
  agentSessionId: string,
  count: number,
): Promise<boolean> {
  try {
    return await postedSince(channel, agentSessionId, count)
  } catch (error) {
    logError('agent.channel.wake_reply_lookup_failed', error, {
      channel_id: channel.sessionId,
      session_id: agentSessionId,
    })

    return false
  }
}
