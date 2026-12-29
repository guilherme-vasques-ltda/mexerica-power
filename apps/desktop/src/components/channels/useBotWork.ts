// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import {
  publishRuntimeStates,
  runtimeStateOf,
  useAgentRuntimeStates,
} from '../../lib/agentRuntimeStates'
import { entityRefQuery } from '../../lib/query/entityRefs'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { relistChat } from '../../mexerica/chat-relist/relistChat'
import { liveReplyEnabled } from '../../mexerica/live-reply/preference'
import { useAgentSessions } from '../sidebar/agentSessions'

import { botChatFallbackWorking, botDescendantIds, botWorkOf, workSince } from './botWork'
import { entityRefsOf } from './entityRefParts'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'
import type { ResolvedEntityRef } from '../../api/entity-ref-types'
import type { Run } from '../sidebar/bot-activity'
import type { BotWork } from './botWork'

/**
 * What the Bot of this chat is doing, read as its sidebar row reads it: the
 * Bot's session and its sub-agents from the listed chats, with their live
 * runtime states. `since` is when it took up this work, if a run says.
 */
export function useBotWork(
  teamId: string,
  botId: string | undefined,
  channelId: string,
): { work: BotWork | null; since: number | undefined } {
  const sessions = useAgentSessions(teamId).data
  const states = useAgentRuntimeStates()
  const run = (conversation: Run['conversation']): Run => ({
    conversation,
    runtimeState: states.get(conversation.sessionId),
  })
  const conversation = botId ? sessions?.find((row) => row.sessionId === botId) : undefined
  const bot = conversation && run(conversation)
  const kids = botId ? (sessions ?? []).filter((row) => row.parentSessionId === botId).map(run) : []
  const work = botWorkOf(bot, kids, channelId)

  useRelistWhenTurnEnds(
    teamId,
    botId,
    runtimeTurnActive(bot?.runtimeState) ? conversation?.activeRun?.streamId : undefined,
  )

  return { work, since: workSince(work, bot) }
}

const isRunningTaskEntity = (data: ResolvedEntityRef | undefined): boolean =>
  data?.accessible === true && data.kind === 'thread' && !data.bot && data.status === 'running'

function agentForBot(
  botId: string,
  agents: ChannelAgent[],
  conversation: Run['conversation'] | undefined,
): ChannelAgent {
  return (
    agents.find((agent) => agent.sessionId === botId) ?? {
      sessionId: botId,
      title: conversation?.title ?? '',
      ownerId: conversation?.owner?.id ?? '',
      avatar: conversation?.avatar,
      avatarBackground: conversation?.avatarBackground,
      provider: conversation?.agentRuntime,
    }
  )
}

/**
 * The Bot to show in the chat's compact fallback working line ("Handling it"),
 * or undefined when the chat is not a 1:1 Bot chat, nothing is actively running,
 * or the chat already renders a live thinking/working line or bottom running Task card.
 */
export function useBotChatFallback(
  teamId: string,
  channelId: string,
  botId: string | undefined,
  agents: ChannelAgent[] | null,
  messages: AgentPersistedMessage[],
): ChannelAgent | undefined {
  const sessions = useAgentSessions(teamId).data
  const states = useAgentRuntimeStates()
  const latestMessage = messages.at(-1)
  const latestThreadRefs =
    botId && agents && latestMessage
      ? entityRefsOf(latestMessage).filter((ref) => ref.kind === 'thread')
      : []
  const resolvedLatestThreads = useQueries({
    queries: latestThreadRefs.map((ref) => entityRefQuery(teamId, ref)),
  })

  if (!botId || !agents) return undefined
  const run = (conversation: Run['conversation']): Run => ({
    conversation,
    runtimeState: states.get(conversation.sessionId),
  })
  const list = sessions ?? []
  const conversation = list.find((row) => row.sessionId === botId)
  const kidIds = botDescendantIds(list, botId)
  const kids = list.filter((row) => kidIds.has(row.sessionId)).map(run)
  const botAgent = agentForBot(botId, agents, conversation)

  return botChatFallbackWorking({
    bot: conversation && run(conversation),
    kids,
    botPresenceState: botAgent.presence?.state,
    channelId,
    hasBottomRunningTaskCard: resolvedLatestThreads.some((result) =>
      isRunningTaskEntity(result.data),
    ),
  })
    ? botAgent
    : undefined
}

// After a person's post lands here: the Bot's turn starts some 0.3 s after the server took it,
// plus the way to its computer. A Bot not at work by the last look is left to the list's poll.
const START_LOOKS_MS = [250, 350, 600, 1_000]

const waitForRunEnd = (sessionId: string, teamId: string, streamId: string) =>
  window.api.agentWaitForRunEnd({ sessionId, teamId, streamId, postDrafts: liveReplyEnabled() })

/**
 * Keeps a Bot's runtime state in step with the server when a post arrives.
 * A person's post is about to start a turn, which no push tells of: the Bot is looked at until
 * it does, so "Thinking…" does not wait for the list's 4 s poll, and goes when the turn ends
 * even without a reply.
 *
 * The channel list can keep an older row for a Bot whose own session fell off
 * the first page, leaving its last active snapshot in the client store after
 * the turn ended; the server's own detail marks that turn idle (or names the
 * live run to wait for), so a finished reply never leaves "Thinking…" behind.
 *
 * A post sent while a turn runs may wait for one of its own, which starts as soon as that one
 * ends: it is looked for then, whichever reply came in between.
 */
export function useBotChatReconcile(
  teamId: string,
  botId: string | undefined,
  channelId: string,
  messages: AgentPersistedMessage[],
): void {
  const latest = messages.at(-1)
  const senderId = latest?.metadata?.sender?.id
  const latestId = latest?.id
  // Set while a person's post may wait for the next turn; `during` is the turn it was sent in.
  const queued = useRef<{ botId: string; during?: string }>(undefined)

  useEffect(() => {
    if (!botId || !latestId || !senderId) return
    const replied = senderId === botId

    // Someone else's Bot, whose session this viewer may not read: the chat's listing tells of it.
    if (!replied && !runtimeStateOf(botId)) return
    if (!replied && runtimeTurnActive(runtimeStateOf(botId))) queued.current = { botId }
    else if (queued.current?.botId !== botId) queued.current = undefined
    // At a turn's start useRelistWhenTurnEnds takes the wait over (one per run), so it is left to it.
    const maxWaits = replied || queued.current ? 3 : 1
    let cancelled = false
    let waited: string | undefined
    const attempts = new Map<string, number>()

    /** Whether the server named a live turn, followed to its end. */
    const probe = async (): Promise<boolean> => {
      const detail = await api.agentGetConversation(botId, teamId, {
        tail: 1,
        messages: 'omit',
        runtimeState: 'omit',
      })

      if (cancelled) return true
      if (detail.runtimeState) publishRuntimeStates([[botId, detail.runtimeState]])
      const streamId = detail.activeRun?.streamId
      const tries = streamId ? (attempts.get(streamId) ?? 0) : 0

      if (!streamId || detail.runtimeState?.state !== 'active') return false
      if (queued.current) {
        queued.current.during ??= streamId
        if (queued.current.during !== streamId) queued.current = undefined
      }
      if (tries < maxWaits) {
        attempts.set(streamId, tries + 1)
        waited = streamId
        try {
          await waitForRunEnd(botId, teamId, streamId)
        } catch {
          return true
        }
        waited = undefined
        if (!cancelled && !(await probe())) await nextTurn()
      }

      return true
    }
    const probeUntilStarted = async () => {
      for (const ms of START_LOOKS_MS) {
        await new Promise((resolve) => setTimeout(resolve, ms))
        if (cancelled || (await probe())) return
      }
    }

    const nextTurn = async () => {
      if (!queued.current) return
      queued.current = undefined
      await probeUntilStarted()
    }
    const look = async () => {
      if (!replied) await probeUntilStarted()
      else if (!(await probe())) await nextTurn()
    }

    void look().catch(() => {})

    return () => {
      cancelled = true
      if (waited) void window.api.agentStopWaitingForRunEnd(waited).catch(() => {})
    }
  }, [botId, teamId, channelId, latestId, senderId])
}

/** The list polls every 4 s; while the Bot's turn runs, its end lists again at once, so the
 *  header and its row stop with the Bot. */
function useRelistWhenTurnEnds(teamId: string, botId: string | undefined, streamId?: string) {
  const client = useQueryClient()

  useEffect(() => {
    if (!botId || !streamId) return
    let open = true

    void waitForRunEnd(botId, teamId, streamId).then(() => {
      if (open) void relistChat(client, teamId, botId)
    })

    return () => {
      open = false
      void window.api.agentStopWaitingForRunEnd(streamId)
    }
  }, [client, teamId, botId, streamId])
}

/** The time now, once a second while `on`. */
export function useTicking(on: boolean): number {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (!on) return
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1000)

    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [on])

  return now
}
