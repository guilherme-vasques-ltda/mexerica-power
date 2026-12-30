// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { hasPendingUserMessage, removePendingUserMessage } from '@/lib/agent/pending-messages'
import { runnableQueue, takePendingUserMessages } from '@/lib/agent/pending-queue'
import { agentRuns, claimAgentRunForSession } from '@/lib/agent/run-admission'
import { addRunChannels, startAgentRunOwnership } from '@/lib/agent/run-store'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { cancelIdleCompactionForSession } from '@/mexerica/idle-compaction/schedule'
import { createIdleReplay } from '@/mexerica/idle-replay/replay'
import { heldOver } from '@/mexerica/queue-delivery/holds'
import { liveWorkflowSteps } from '@/mexerica/workflows/withdraw'

import { pauseGate } from '@/mexerica/turn-pause/admission'

import { claimAgentRunOrEnqueue } from './claim-or-enqueue'
import { AGENT_RUN_TTL_MS } from './constants'
import { traceAgentChatEvent } from './trace'

import type { AgentRun, AgentRunTrace } from './types'
import type {
  AgentRunFrameSink,
  ChannelTurnArgs,
  ChannelTurnResult,
  QueuedTurnResult,
  QueuedTurnTiming,
} from '@/lib/agent/turn-runner'

export { claimAgentRunOrEnqueue } from './claim-or-enqueue'
export type { ClaimOrEnqueueResult } from './claim-or-enqueue'
export {
  agentRuns,
  claimAgentRunForSession,
  getLocalActiveAgentRun,
  hasActiveAgentRunForSession,
} from '@/lib/agent/run-admission'

export function agentRunKey(userId: string, streamId: string): string {
  return `${userId}:${streamId}`
}

/**
 * Agent runs still streaming (not yet done) on this replica. Lives here rather
 * than beside its shutdown-drain caller in run-frames: it only reads the map
 * above, and splitting it off put run-frames and run-registry in an import
 * cycle.
 */
export function listInFlightAgentRuns(): AgentRun[] {
  const runs: AgentRun[] = []

  for (const run of agentRuns.values()) if (!run.done) runs.push(run)

  return runs
}

/** Bridges whose actor is the verified human sender; other headless turns act as the session owner. */
export const HUMAN_SENDER_SOURCES = new Set(['slack.agent', 'discord.agent', 'mcp'])

export function createAgentRun(
  userId: string,
  sessionId: string,
  streamId: string,
  trace?: AgentRunTrace,
  options: {
    runtimeOwned?: boolean
    channelIds?: string[]
    channelWoken?: boolean
    executionId?: string
    humanTurn?: boolean
  } = {},
): AgentRun {
  const executionId = options.executionId ?? randomUUID()
  const now = Date.now()
  const abortController = new AbortController()
  const channelIds = [...(options.channelIds ?? [])]
  const idleReplay = createIdleReplay()

  // Every replica's readers see the channels it answers, so they show it typing.
  void addRunChannels(userId, streamId, channelIds).catch((err: unknown) => {
    logError('agent.run.channels_write_failed', err, { session_id: sessionId, stream_id: streamId })
  })

  return {
    key: agentRunKey(userId, streamId),
    streamId,
    sessionId,
    userId,
    trace,
    executionId,
    humanTurn: options.humanTurn,
    ...(options.runtimeOwned ? { runtimeOwned: true } : {}),
    channelIds,
    ...(options.channelWoken ? { channelWoken: true } : {}),
    get frames() {
      return idleReplay.read()
    },
    idleReplay,
    done: false,
    abortController,
    subscribers: new Set(),
    createdAt: now,
    lastAccessAt: now,
    lastFrameAt: now,
    releaseOwnership: startAgentRunOwnership(userId, sessionId, streamId, {
      actorUserId: trace?.userId ?? userId,
      teamId: trace?.teamId,
      turnKey: executionId,
      humanTurn: options.humanTurn,
      runtimeOwned: options.runtimeOwned,
      onCancellationRequested: () => {
        abortController.abort()
      },
    }),
  }
}

/** Mexerica: refuses a new conversation while draining, before its message is stored. */
export function assertAcceptingRuns(): void {
  if (isShuttingDown())
    throw new AppError(503, 'server_draining', 'Server is shutting down; please retry')
}

/** Register a new run, rejecting if the process is draining for shutdown so the
 *  drainer can't miss a freshly created run. Shared by every run-creation path.
 *  Output the runtime carries on by itself still lands here and nowhere else (#3796).
 *  Mexerica: so does a turn whose message is `stored`, which a resend would find and never run. */
export function registerAgentRun(run: AgentRun, stored = false): void {
  if (isShuttingDown() && !run.runtimeOwned && !stored) {
    // The run already allocated an ownership lease (heartbeat timer + Redis owner
    // keys) in createAgentRun. Release it before rejecting, otherwise an unregistered
    // run leaks its setInterval and lingering owner keys. Covers every call site.
    run.releaseOwnership()
    traceAgentChatEvent('error', 'agent.chat.run.register_rejected_draining', run.trace, {
      run_age_ms: Date.now() - run.createdAt,
      frame_count: run.frames.length,
      done: run.done,
    })
    throw new AppError(503, 'server_draining', 'Server is shutting down; please retry')
  }
  agentRuns.set(run.key, run)
  void cancelIdleCompactionForSession(run.sessionId, 'new_turn_started')
  traceAgentChatEvent('info', 'agent.chat.run.registered', run.trace, {
    run_key: run.key,
    frame_count: run.frames.length,
    in_flight_run_count: listInFlightAgentRuns().length,
  })
}

export type { AgentRunFrameSink } from '@/lib/agent/turn-runner'

/**
 * Mirror the run's frames into a caller's sink by adding it as one more run
 * subscriber, alongside whatever SSE responses are attached. The sink contract
 * is non-throwing, but guard anyway: subscribers are poked synchronously from
 * appendAgentRunFrame, so a sink bug must never break the pump loop or the
 * other subscribers.
 */
export function attachAgentRunFrameSink(
  run: AgentRun,
  frameSink: AgentRunFrameSink,
  logEventName: string,
  logMeta: Record<string, unknown>,
): void {
  let nextFrameIndex = 0
  let sinkDone = false
  const sinkSubscriber = {
    poke: () => {
      try {
        while (nextFrameIndex < run.frames.length) {
          frameSink.frame(run.frames[nextFrameIndex++]!)
        }
        if (run.done && !sinkDone) {
          sinkDone = true
          run.subscribers.delete(sinkSubscriber)
          frameSink.done()
        }
      } catch (err) {
        logError(logEventName, err, logMeta)
      }
    },
  }

  run.subscribers.add(sinkSubscriber)
  sinkSubscriber.poke()
}

const QUEUED_TURN_POLL_MS = 500
const QUEUED_TURN_TIMEOUT_MS = 50 * 60_000

/**
 * The one admission path for a channel message (Slack, Lark, Discord): run it
 * now, or queue it and wait for the busy turn to end. `onQueued` runs before
 * the wait. `carried` never includes the message itself.
 */
export async function admitChannelTurn(
  args: ChannelTurnArgs,
  timing?: QueuedTurnTiming,
): Promise<ChannelTurnResult> {
  const claim = await claimAgentRunOrEnqueue(args)

  if (claim.mode === 'run') {
    return { ...claim, carried: claim.carried.filter((entry) => entry.id !== args.message.id) }
  }
  if (claim.mode === 'dropped') return claim
  await args.onQueued?.(claim.activeActorUserId)

  return awaitQueuedTurn({ ...args, messageId: args.message.id }, timing)
}

/**
 * Waits out the busy turn a channel message (Slack, Lark, Discord) was queued
 * behind, then claims the next turn for it. The release-time starter leaves
 * channel messages alone, because only the handler that got one can reply in
 * its channel. `carried` is everything else queued, without this message.
 */
export async function awaitQueuedTurn(
  args: { userId: string; sessionId: string; messageId: string; actorUserId?: string },
  timing: QueuedTurnTiming = { pollMs: QUEUED_TURN_POLL_MS, timeoutMs: QUEUED_TURN_TIMEOUT_MS },
): Promise<QueuedTurnResult> {
  const deadline = Date.now() + timing.timeoutMs

  while (await hasPendingUserMessage(args.userId, args.sessionId, args.messageId)) {
    const release = await claimAgentRunForSession(args.userId, args.sessionId)

    if (release) {
      try {
        const ready = await runnableQueue(args.userId, args.sessionId)

        if (ready.some((entry) => entry.id === args.messageId)) {
          const actor = args.actorUserId ?? args.userId
          const paused = await pauseGate(args.sessionId)
          const carried = await takePendingUserMessages(
            args.userId,
            args.sessionId,
            ready.filter(
              (entry) =>
                !entry.computerWait &&
                (!paused || paused.admits(entry)) &&
                !entry.metadata?.botTopicRelay &&
                (entry.actorUserId ?? args.userId) === actor,
            ),
            'forTurn',
          )

          if (carried.some((entry) => entry.id === args.messageId)) {
            const others = await liveWorkflowSteps(
              carried.filter((entry) => entry.id !== args.messageId),
            )

            // The handler waiting here answers for its own message. A withdrawn step is over.
            heldOver(
              args.userId,
              args.sessionId,
              carried.filter((entry) => !others.includes(entry)),
            )

            return { mode: 'run', release, carried: others }
          }
        }
      } catch (error) {
        release()
        throw error
      }
      release()
    }
    if (Date.now() >= deadline) {
      await removePendingUserMessage(args.userId, args.sessionId, args.messageId)

      return { mode: 'expired' }
    }
    await new Promise((resolve) => setTimeout(resolve, timing.pollMs))
  }

  return { mode: 'taken' }
}

export function scheduleAgentRunCleanup(run: AgentRun) {
  if (run.cleanupTimer) clearTimeout(run.cleanupTimer)
  run.cleanupTimer = setTimeout(() => {
    if (agentRuns.get(run.key) === run && run.done) agentRuns.delete(run.key)
  }, AGENT_RUN_TTL_MS)
}
