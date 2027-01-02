// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'
import { botContextOnly } from '@/mexerica/channel-mentions'
import { REMINDER_SENDER_PREFIX, wokenBy } from '@/mexerica/own-request/woken-by'
import {
  groupBotMembershipField,
  groupBotPause,
  groupBotPauseField,
  groupBotWakeVersion,
} from '@/mexerica/group-bot-pause/state'
import { isPauseNote } from '@/mexerica/turn-pause/actor'

import { ownRead } from './db/bot-guests'
import { unansweredNotice } from './db/channel-notes'
import { isChannel, postText } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'
import { clearReplyFailed, notebookMemberKey } from './db/participants'
import { parseMessageMetadata, systemSender } from './message-metadata'
import { remindUnreportedThreads } from './thread-unreported'
import { fenceUntrusted } from './untrusted-content'

import type { AgentConversation } from './db'
import type { PendingUserMessage } from './pending-messages'
import type { StartTurn } from './thread-unreported'

/** How many turn ends one unanswered post is reminded at, per Bot. */
export const MAX_REMINDERS = 3

/**
 * A Bot speaks in a chat only with channel_post, so a turn a person's post or
 * answer woke can end with the reply only in its own transcript (#5162). When
 * such a turn ends normally, each chat that woke it and is the Bot's to answer
 * (its 1:1 chat, or a group it leads or that has no lead), whose newest post is still that
 * person's, gets one more turn: a Nuphos notice carrying the post. That notice
 * is no chat's wake, so it never cascades by itself; its own turn's end is
 * checked the same way, and `agentReminders` caps a post at MAX_REMINDERS per Bot
 * however many turns woke on it.
 */
export async function remindUnanswered(
  agent: AgentConversation,
  woke: readonly Pick<PendingUserMessage, 'id' | 'source' | 'metadata' | 'answers' | 'speaksIn'>[],
  finishReason: string | undefined,
  start: StartTurn,
): Promise<void> {
  if (finishReason !== 'stop') return
  const { sessionId } = agent

  // Mexerica (MEP-1787): a paused turn's Continue owes the same reply to the chat it came from.
  for (const channelId of new Set(
    woke.flatMap(
      (m) => wokenBy(m) ?? m.answers?.channelId ?? (isPauseNote(m) ? m.speaksIn : undefined) ?? [],
    ),
  )) {
    // Its turn ran, so its couldn't-reply record no longer says how it is, though it did not post.
    await clearReplyFailed(channelId, sessionId).catch(() => undefined)
    await remindOne(agent, channelId, start).catch((error: unknown) => {
      logError('agent.channel.remind_failed', error, {
        channel_id: channelId,
        session_id: sessionId,
      })
    })
  }
  await remindUnreportedThreads(agent, woke, start)
}

/**
 * Whether the agent posted in the chat at `index` or later: given the chat's
 * post count as a turn began, whether that turn answered there.
 */
export async function postedSince(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  agentSessionId: string,
  index: number,
): Promise<boolean> {
  const post = await agentMessages().findOne(
    {
      sessionId: channel.sessionId,
      userId: channel.userId,
      index: { $gte: index },
      'metadata.sender.id': agentSessionId,
    },
    { projection: { _id: 1 } },
  )

  return post !== null
}

async function remindOne(agent: AgentConversation, channelId: string, start: StartTurn) {
  const { sessionId } = agent
  const channel = await agentConversations().findOne({ sessionId: channelId })

  if (
    !channel?.teamId ||
    channel.archivedAt ||
    !isChannel(channel) ||
    !channel.agentSessionIds?.includes(sessionId)
  )
    return
  const pause = groupBotPause(channel, sessionId)
  const wakeVersion = groupBotWakeVersion(channel, sessionId)

  if (pause?.paused) return
  // A group with a lead leaves it to the lead; one without (#6346) leaves it to each Bot that was woken.
  if (channel.leadAgentSessionId && channel.leadAgentSessionId !== sessionId) return
  const [newest] = await agentMessages()
    .find({ sessionId: channelId, userId: channel.userId })
    .sort({ index: -1 })
    .limit(1)
    .toArray()

  // Never in its own turn where it is only a guest, judged once the post is in hand (MEP-207).
  if ((await ownRead(channel, sessionId, agent.userId, false, [], false))[1]) return
  const metadata = parseMessageMetadata(newest?.metadata)

  // The Bot's own post is newest once it answered.
  if (!newest || newest.index < (pause?.skipBefore ?? 0) || metadata?.sender.type !== 'user') return
  if (botContextOnly(metadata, sessionId)) return
  // A post it has not been shown has its own wake coming. An answer to its card it was given.
  if (!metadata.requestId && (channel.agentReadIndex?.[sessionId] ?? -1) < newest.index) return
  const reminded = `agentReminders.${sessionId}`
  const last = channel.agentReminders?.[sessionId]
  const count = last?.index === newest.index ? last.count : 0

  if (count >= MAX_REMINDERS) return
  const claimed = await agentConversations().updateOne(
    {
      sessionId: channelId,
      teamId: channel.teamId,
      kind: 'channel',
      agentSessionIds: sessionId,
      archivedAt: { $exists: false },
      [groupBotMembershipField(sessionId)]: channel.notebookEpochs?.[
        notebookMemberKey('bot', sessionId)
      ] ?? { $exists: false },
      [`${groupBotPauseField(sessionId)}.version`]: pause?.version ?? { $exists: false },
      ...(last
        ? { [`${reminded}.index`]: last.index, [`${reminded}.count`]: last.count }
        : { [reminded]: { $exists: false } }),
    },
    { $set: { [reminded]: { index: newest.index, count: count + 1 } } },
  )

  if (claimed.modifiedCount === 0) return
  const post = fenceUntrusted(
    'channel-message',
    `${metadata.sender.displayName}: ${postText(newest.parts)}`,
    '',
  ).trimEnd()
  // Queued behind the turn that just ended.
  const { run } = await start(
    {
      userId: agent.userId,
      teamId: channel.teamId,
      targetSessionId: sessionId,
      messageId: randomUUID(),
      locale: agent.metadata?.locale ?? 'en-US',
      // It may answer there unattended, as the wake it follows could.
      speaksIn: channelId,
    },
    agent,
    `${unansweredNotice(channel)}\n\n${post}`,
    'agent.resource',
    {
      ...systemSender(
        `${REMINDER_SENDER_PREFIX}${channelId}`,
        'Nuphos',
        `/teams/${channel.teamId}/agent/${channelId}`,
      ),
      postsFrom: newest.index,
      ...(wakeVersion ? { groupPauseVersion: wakeVersion } : {}),
    },
  )

  run.catch((error: unknown) => {
    logError('agent.channel.remind_failed', error, { channel_id: channelId, session_id: sessionId })
  })
}
