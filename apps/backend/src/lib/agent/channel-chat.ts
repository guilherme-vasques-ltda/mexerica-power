// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the quiet fire of an automation adds a few lines */
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'
import { isUpstreamRateLimit } from '@/lib/claude-code-preview/acp-refusal-notice'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import {
  addressedAgents,
  withLegacyRecipients,
  withReplyRecipient,
} from '@/mexerica/channel-router'
import { postMark } from '@/mexerica/chrome-extension/asker'
import { passChrome, sourcesOf } from '@/mexerica/chrome-extension/model-lock'
import { stampReplyOrigin } from '@/mexerica/engine/reply-origin'
import { currentGroupBotPause, groupBotWakeVersion } from '@/mexerica/group-bot-pause/state'
import { canPauseGroupBotIn } from '@/mexerica/group-bot-pause/view'
import { GUEST_MARK } from '@/mexerica/guest-turn/mark'
import { installGuestChat } from '@/mexerica/guest-turn/post'
import { stampSignedInPost } from '@/mexerica/notebooks/post'
import { settleCited } from '@/mexerica/projects/agents/settle'
import { owedTo, oweWakes, settleOwed } from '@/mexerica/owed-wakes/store'
import { answerFirst } from '@/mexerica/model-config/answer-first'
import { ownerWentFirst } from '@/mexerica/model-config/owner-went-first'
import { ownerWroteInChat } from '@/mexerica/outside-check/suspect-turn'
import { isPublicBot } from '@/mexerica/public-bots'
import { guestBotsOpen } from '@/mexerica/public-bots-state'
import { reactedInChannel } from '@/mexerica/reactions/social-channel'
import { endPauseByMessage } from '@/mexerica/turn-pause/admission'
import { stampChatClient } from '@/mexerica/chat-ui/channel-client'

import { externalPost } from './channel-external-post'
import { hasChannelPost, persistChannelPost } from './channel-post-transcript'
import { replyQuote } from './channel-reply'
import { channelNoticeSender, steerQueuedNotice, steerRunningTurn } from './channel-wake'
import { agentMessages, getConversationBySessionId } from './db'
import { assertGuestPostAllowed, assertNotGuestChat, guestOf } from './db/bot-guests'
import { channelNotice } from './db/channel-notes'
import { chatName, isChannel } from './db/channels'
import { clearReplyFailed, clearSpent } from './db/participants'
import { bumpConversationActivity } from './db/read-state'
import { agentConversations } from './db/shared'
import { notePost } from './mentions'
import { takeCreatedTriggers } from './pending-created-triggers'
import { listPendingUserMessages } from './pending-queue'
import { lastTurnFailsAgain, noteReplyFailed } from './reply-failed'
import { sessionReleased } from './session-released'

import type { UsedAnswer } from '@/mexerica/saved-answers/mark'
import type { AgentConversation } from './db'
import type { ReplyOrigin } from './db/shared'
import type { MessageMetadata } from './message-metadata'
import type { Filter } from 'mongodb'

export { hasChannelPost } from './channel-post-transcript'

type Post = {
  id: string
  text: string
  metadata: MessageMetadata
  files?: object[]
  /** Typed in the app by a signed-in person, not sent with a CLI or agent-run token. */
  signedIn?: boolean
  /** Scheduled posts wait for an agent to become available without steering active work. */
  deferWake?: true
  requireConversation?: Filter<AgentConversation>
  chatClient?: import('@/mexerica/chat-ui/channel-client').ChatClient
  /** Mexerica (MEP-1768): an automation's fire that marks nothing unread; its Bot's turn decides. */
  newsOnly?: true
  topicReply?: (
    channel: AgentConversation,
    post: Post,
    persist: () => Promise<boolean>,
  ) => Promise<boolean>
  publicSearch?: import('@/mexerica/engine/public-search-policy').SearchConsent
}

export async function postChannelMessage(
  channel: AgentConversation,
  input: Post,
  authorSessionId?: string,
  replyOrigin?: ReplyOrigin,
): Promise<boolean> {
  const teamId = channel.teamId

  if (!teamId) return false
  const duplicate = await hasChannelPost(channel.sessionId, channel.userId, input.id)
  const metadata = duplicate ? input.metadata : await recipientsForPost(channel, input)
  const post = { ...input, metadata }

  await passChrome(channel.sessionId, sourcesOf([post]))
  const persist = () => persistChannelPost({ ...channel, teamId }, post)
  // Mexerica (MEP-2656): written before the post, so a server that dies before the wake leaves it owed.
  const owed =
    !duplicate && !authorSessionId && !post.publicSearch && config.mexericaOwedWakes.enabled

  if (owed)
    await oweWakes({
      teamId,
      channelId: channel.sessionId,
      postId: post.id,
      ...(post.signedIn ? { signedIn: true } : {}),
      ...(post.newsOnly || post.deferWake ? { waits: true } : {}),
    }).catch((error: unknown) => {
      logError('mexerica.owed_wakes.failed', error, { channel_id: channel.sessionId })
    })
  const topicReply =
    !post.publicSearch &&
    !authorSessionId &&
    (await post.topicReply?.(channel, post, duplicate ? async () => true : persist))

  if (duplicate || (!topicReply && !(await persist()))) return false
  if (replyOrigin && authorSessionId === replyOrigin.botSessionId)
    await stampReplyOrigin(channel, post.id, replyOrigin).catch(() => {})
  await stampSignedInPost(channel, post, authorSessionId)
  if (!authorSessionId) await stampChatClient(channel, post)
  let told = !post.newsOnly
  const tell = async () => {
    await bumpConversationActivity(channel.sessionId, channel.userId)
    await notePost({ ...channel, teamId }, post, authorSessionId !== undefined)
  }

  if (told) await tell()
  if (authorSessionId) {
    // It replied: its couldn't-reply record no longer says how it is.
    await clearReplyFailed(channel.sessionId, authorSessionId)
    await clearSpent(authorSessionId)
    await agentConversations().updateOne(
      { sessionId: authorSessionId },
      { $addToSet: { channelWakes: channel.sessionId } },
    )
  } else if (
    !topicReply &&
    !post.publicSearch &&
    (post.metadata.botMentions || !(await reactedInChannel({ ...channel, teamId }, post)))
  )
    told = (await wakeChannelAgents({ ...channel, teamId }, undefined, post)) || told
  else if (owed) await settleOwed(channel.sessionId, post.id).catch(() => undefined)
  // No Bot took it, so nobody else will tell of it.
  if (!told) await tell()

  return true
}

async function recipientsForPost(channel: AgentConversation, post: Post): Promise<MessageMetadata> {
  if (post.metadata.botMentions) return withReplyRecipient(channel, post.metadata)

  return canPauseGroupBotIn(channel)
    ? withLegacyRecipients(channel, post).catch(() =>
        post.metadata.replyTo || post.text.includes('@')
          ? { ...post.metadata, botMentions: [] }
          : post.metadata,
      )
    : post.metadata
}

/**
 * An agent's turn ended: each channel it posted in wakes its other agents once,
 * with everything it said. No count stops agents waking each other: the channel
 * guidance has them post only when it has to do with them (#5454).
 */
export async function wakeAfterTurn(agentSessionId: string): Promise<void> {
  // Mexerica (MEP-2961): a cited Agent's reply goes back to its project's conversation.
  await settleCited(agentSessionId).catch((error: unknown) => {
    logError('mexerica.projects.cited_settle_failed', error, { session_id: agentSessionId })
  })
  const agent = await agentConversations().findOneAndUpdate(
    { sessionId: agentSessionId, channelWakes: { $exists: true } },
    { $unset: { channelWakes: '' } },
    { returnDocument: 'before' },
  )

  for (const channelId of agent?.channelWakes ?? []) {
    const channel = await getConversationBySessionId(channelId)

    if (channel?.teamId && isChannel(channel))
      await wakeChannelAgents({ ...channel, teamId: channel.teamId }, agentSessionId)
  }
}

export async function wakeChannelAgents(
  channel: AgentConversation & { teamId: string },
  authorSessionId: string | undefined,
  post?: Pick<Post, 'text' | 'metadata' | 'signedIn' | 'newsOnly' | 'deferWake'> & { id?: string },
): Promise<boolean> {
  const recipients = await addressedAgents(
    channel,
    (channel.agentSessionIds ?? []).filter((id) => id !== authorSessionId),
    post,
  )

  if (post?.id && config.mexericaOwedWakes.enabled)
    await owedTo(channel.sessionId, post.id, recipients).catch(() => undefined)
  if (recipients.length === 0) return false
  // A fire that may end quietly waits for a turn of its own, never steered into a running one.
  const waits = authorSessionId !== undefined || post?.newsOnly === true || post?.deferWake === true
  const woken = await Promise.all(
    recipients.map((sessionId) =>
      notifyAgent(
        channel,
        sessionId,
        waits,
        post?.signedIn && !channel.external ? post.metadata.sender.id : undefined,
        post?.id,
      ).catch(async (error: unknown) => {
        logError('agent.channel.wake_failed', error, {
          channel_id: channel.sessionId,
          session_id: sessionId,
        })

        await noteReplyFailed(channel.sessionId, sessionId, error)

        return false
      }),
    ),
  )

  return woken.every(Boolean)
}

/**
 * Posts in a channel in this agent's name. channel_post is the only way an agent
 * speaks there: a channel-woken turn's own text stays in its transcript.
 */
export async function postAsAgent(
  channelId: string,
  agent: Pick<AgentConversation, 'sessionId' | 'title' | 'agentRuntime'>,
  text: string,
  files: object[] = [],
  /** The index of the one post it answers, which it then quotes unless that post is the newest. */
  replyTo?: number,
  /** The Bot token a script posted with, kept for audit. */
  cliTokenId?: string,
  /** The Task that wrote the post in the Bot's name. */
  via?: string,
  /** Posted by the Bot's guest turn, the only one that speaks where it is only a guest (MEP-207). */
  asGuest = false,
  inThread = false,
  replyOrigin?: ReplyOrigin,
  /** Mexerica: the kept answers its turn used, shown above the post. */
  usedAnswers: UsedAnswer[] = [],
  /** Mexerica: what must still hold of the channel as the post is saved; it is not posted otherwise. */
  requireConversation?: Filter<AgentConversation>,
): Promise<string | undefined> {
  const channel = await getConversationBySessionId(channelId)

  if (!channel || !isChannel(channel) || !channel.agentSessionIds?.includes(agent.sessionId))
    return undefined
  if (
    channel.guestAgentIds?.includes(agent.sessionId) ||
    channel.guestSpans?.some((span) => span.agentSessionId === agent.sessionId)
  ) {
    const ownerId = (await getConversationBySessionId(agent.sessionId))?.userId ?? ''

    await assertGuestPostAllowed(channel, agent.sessionId, ownerId)
    if (!asGuest) assertNotGuestChat(channel, agent.sessionId, ownerId)
  }
  const quote = await replyQuote(channel, replyTo)
  // Under the newest post a quote only repeats it. Slack threads by the quote, so keeps it.
  const later = { sessionId: channel.sessionId, userId: channel.userId, index: { $gt: replyTo } }
  const shown = quote && (channel.external || (await agentMessages().findOne(later)))
  // An external chat's people are in Slack or Telegram: the post is a message there, or nothing.
  const { id, telegramThreadId } = channel.external
    ? await externalPost(channel, agent, text, files, quote, inThread, via)
    : { id: randomUUID() }
  const createdTriggers = await takeCreatedTriggers(channel.sessionId, agent.sessionId)

  const posted = await postChannelMessage(
    channel,
    {
      id,
      text,
      ...(requireConversation ? { requireConversation } : {}),
      metadata: {
        version: 1,
        sender: {
          type: 'agent',
          id: agent.sessionId,
          displayName: agent.title || 'Mexerica agent',
          ...(agent.agentRuntime ? { agentRuntime: agent.agentRuntime } : {}),
        },
        source: 'agent.thread',
        ...(telegramThreadId ? { telegramThreadId } : {}),
        sourceSessionId: via ?? agent.sessionId,
        sentAt: new Date().toISOString(),
        ...(shown ? { replyTo: quote } : {}),
        ...(createdTriggers.length > 0 ? { createdTriggers } : {}),
        ...(usedAnswers.length > 0 ? { usedAnswers } : {}),
        ...(cliTokenId ? { cliTokenId } : {}),
        ...(asGuest ? GUEST_MARK : {}),
        ...(await postMark(via ?? agent.sessionId, asGuest)),
      },
      files,
    },
    agent.sessionId,
    replyOrigin,
  )

  return posted || !requireConversation ? id : undefined
}

/** Lazy so importing this does not pull in the route graph. */
const stopRun = async (userId: string, sessionId: string) =>
  (await import('@/routes/agent/run-cancel')).cancelSessionRun(userId, sessionId)

/**
 * Tells an agent its channel has news. A person's post reaches a running turn
 * at once, steered in like a follow-up typed in the conversation, or as soon as
 * a starting turn can take it; otherwise an idle agent starts a turn now and a
 * busy one finds the notice in its queue when that turn ends. One notice per agent and channel waits at a time, and the
 * agent then reads all of it, so a second notice is dropped here and costs
 * nothing.
 */
export async function notifyAgent(
  channel: AgentConversation & { teamId: string },
  sessionId: string,
  fromAgent: boolean,
  /** Who typed the post in the signed-in app: it ends the Bot's pause, as in a direct conversation (MEP-1787). */
  person?: string,
  postId?: string,
): Promise<boolean> {
  // Resolve recipients first, so a paused agent never turns a directed call into a broadcast.
  const group =
    canPauseGroupBotIn(channel) || groupBotWakeVersion(channel, sessionId)
      ? await currentGroupBotPause(channel, sessionId)
      : undefined

  if (group?.unavailable || group?.state?.paused) return false
  if (postId && group?.state?.skipBefore) {
    const recent = await agentMessages().findOne({
      sessionId: channel.sessionId,
      userId: channel.userId,
      messageId: postId,
      index: { $gte: group.state.skipBefore },
    })

    if (!recent) return false
  }
  const agent = await getConversationBySessionId(sessionId)

  // An archived agent stays archived: a channel post does not wake it back.
  if (!agent?.teamId || agent.teamId !== channel.teamId || isChannel(agent) || agent.archivedAt)
    return false
  // An agent runs as its owner, so it goes quiet once its owner leaves the team.
  if (!(await getTeamMembership(agent.userId, channel.teamId))) return false
  if (lastTurnFailsAgain(channel, sessionId, fromAgent)) return false
  // Brought in by a teammate, whoever is there, it answers only while public (#5683), and
  // only in a guest turn of its own, never in its owner's conversation (MEP-207).
  if (guestOf(channel, agent.sessionId)) {
    if (isPublicBot(agent) && (await guestBotsOpen())) {
      const { wakeGuestBot } = await import('@/mexerica/guest-turn/turn')

      wakeGuestBot(channel, agent, fromAgent, group?.version)
    }

    return false
  }
  // The title is a member's words, so it travels only in the metadata.
  const metadata = {
    ...channelNoticeSender(channel.teamId, channel, wakeName(channel)),
    ...(group?.version ? { groupPauseVersion: group.version } : {}),
  }

  // A teammate carries on only what stopped in this chat, never what the owner left open elsewhere.
  const resumed =
    person !== undefined &&
    (await endPauseByMessage(
      sessionId,
      person,
      person === agent.userId ? undefined : channel.sessionId,
    ))

  // Mexerica: the owner's message takes the turn of an introduction that has said nothing yet.
  const first = person === agent.userId && (await answerFirst(agent, channel.sessionId, stopRun))

  // An agent's posts still wait for the turn to end: one wake per turn (#1458).
  if (!fromAgent && !first && (await steerRunningTurn(agent, channel, metadata))) return true
  // Mexerica (MEP-1823): writing here also ends what a suspicious text held back, as the turn starts.
  if (person === agent.userId) {
    await ownerWroteInChat(sessionId, channel.sessionId)
    await ownerWentFirst(agent)
  }
  const waiting = (await listPendingUserMessages(agent.userId, sessionId)).find(
    (message) =>
      message.metadata?.sender?.id === metadata.sender.id &&
      message.metadata?.groupPauseVersion === metadata.groupPauseVersion,
  )
  const queued = waiting?.id ?? (await startNotice(channel, agent, metadata))

  // What the pause held, this chat's own notice included, starts now.
  if (resumed) sessionReleased(agent.userId, sessionId)
  // A turn still starting refused the steer above: the post must not wait for its end.
  if (queued && !fromAgent && !first) steerQueuedNotice(agent, channel, metadata, queued)

  return true
}

/** What the Bot's own conversation calls the chat that woke it: a Slack channel by its Slack name. */
export const wakeName = (channel: AgentConversation) =>
  channel.external === 'slack'
    ? `Slack #${(channel.title ?? '').replace(/^#/, '')}`
    : channel.external === 'telegram'
      ? `Telegram ${channel.title ?? 'chat'}`
      : chatName(channel) || `${BRAND_NAME} channel`

/** Starts the notice's turn, or queues it: the id of a queued notice. */
async function startNotice(
  channel: AgentConversation & { teamId: string },
  agent: AgentConversation,
  metadata: MessageMetadata,
): Promise<string | undefined> {
  const messageId = randomUUID()
  // Lazy so importing this does not pull in the route graph.
  const { startConversationTurn } = await import('./conversation-turn')
  const { status, run } = await startConversationTurn(
    {
      userId: agent.userId,
      teamId: channel.teamId, // The agent's too: only the channel's team wakes.
      targetSessionId: agent.sessionId,
      messageId,
      locale: agent.metadata?.locale ?? 'en-US',
      ...(agent.agentRuntime === 'mexerica-engine' ? { ownTurn: true as const } : {}),
    },
    agent,
    // Fixed per channel, so the queue's dedupe keeps one.
    channelNotice(channel),
    'agent.resource',
    metadata,
  )

  // The channel already has its line: runTurn reports a notice it could not run.
  run.catch((error: unknown) => {
    logError(
      'agent.channel.turn_failed',
      error,
      { team_id: channel.teamId, channel_id: channel.sessionId, session_id: agent.sessionId },
      isUpstreamRateLimit(error) ? 'warn' : 'error',
    )
  })

  return status === 'queued' ? messageId : undefined
}

installGuestChat({ post: postAsAgent, wake: wakeChannelAgents, failed: noteReplyFailed })
