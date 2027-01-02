// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
// Run-side state for one Claude Code preview turn: the run frames go to, the
// tool steps seen so far, and the stream handoff when a blocking decision
// parks the turn (the desktop needs the SSE stream to END, then re-attaches
// on a new streamId once it has decided).
import { randomUUID } from 'node:crypto'

import { unstoreRequeuedMessages } from '@/lib/agent/db'
import { takePendingUserMessages } from '@/lib/agent/pending-queue'
import { usageResetsAtOf } from '@/lib/agent/reply-failed'
import { requeueTurnQueue } from '@/lib/agent/session-released'
import { lostSendSince } from '@/lib/agent/turn-offline'
import { bindPreviewRunFrameBridge } from '@/lib/claude-code-preview/run-frame-bridge'
import { outOfUsageUntilReset, refusedForMemory } from '@/lib/claude-code-preview/runtime-refusal'
import { deliverHeld } from '@/mexerica/queue-delivery/deliver'

import {
  appendAgentRunDone,
  appendAgentRunFrame,
  appendAgentRunPhase,
  appendAgentRunTurnComplete,
  finishAgentRun,
} from './run-frames'
import { createAgentRun, registerAgentRun } from './run-registry'
import { turnInputMessages } from './turn-start-frame'

import type { AgentChatBody, AgentRun } from './types'
import type { ConversationTriggerRunKind } from '@/lib/agent/conversation-trigger-run'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { LostPrompt } from '@/lib/agent/lost-prompt'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { PreviewDecision, PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { TurnUsageReport } from '@/lib/claude-code-preview/preview-agent-update'
import type { PreviewFrameConsumer } from '@/lib/claude-code-preview/run-frame-bridge'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'
import type { CompactionTarget } from '@/mexerica/auto-compaction/policy'
import type { CompactionEvidence } from '@/mexerica/manual-compaction/outcome'
import type { RecoveryAccount } from '@/mexerica/routine-reconnect/state'
import type { UIMessage } from 'ai'

export type PreviewChatTurnArgs = {
  run: AgentRun
  sessionId: string
  teamId: string
  userId: string
  actorUserId?: string
  origin: AgentSessionOrigin
  scheduledTriggerId?: string
  /** Mexerica (MEP-1790): the automation this turn runs, by its schedule or by Run now. */
  automationId?: string
  automationInstructions?: string
  packageRoutineId?: string
  routineRecovery?: RecoveryAccount
  /** Its owner watches this run and answers what it asks: what the automation was when it started. */
  rehearsal?: string
  isolatedAutomation?: boolean
  triggerTimeoutMs?: number
  turnSource?: string
  botTopicQuestionIds?: string[]
  compactionTarget?: CompactionTarget
  /**
   * Mexerica (MEP-1981): gets what a compaction the person asked for did, instead of the
   * transcript: nothing yet as its command goes out, then what the agent answered.
   */
  onManualCompaction?: (evidence: CompactionEvidence) => void
  triggerKind?: ConversationTriggerRunKind
  /** Server-side origin confirmed this turn started without interactive input. */
  observeRepeatedFailures?: boolean
  /** The actor sent this turn's message themselves, so their Personal Credentials apply. */
  humanTurn?: boolean
  /** An authenticated sign-in initiated this send. CLI or agent tokens do not qualify. */
  signedIn?: boolean
  catalogSignInId?: string
  /** The open question this turn's message answers. */
  decisionReplyTo?: string
  messages: UIMessage[]
  firstMessage: string
  locale: string
  endpoint: TeamRuntimeEndpoint
  kubeContext?: string
  /** The client driving this turn can run port forwards and other client-side local tools. */
  localToolsEnabled?: boolean
  /** The client driving this turn draws the secure input card. */
  secretCardEnabled?: boolean
  /** The client driving this turn shows an undo for what was done without asking. */
  actionUndo?: boolean
  /** That undo covers an edit in My tasks too. */
  taskUndo?: boolean
  /** Chart types the client driving this turn can draw. */
  chartTypes?: string[]
  /** Chat UI blocks the client driving this turn can draw. */
  uiCatalog?: string[]
  /** The client driving this turn draws the card of a paused turn (MEP-1574). */
  turnPauseClient?: boolean
  /** Set when the client is resuming a turn rather than sending a new message. */
  resume?: { reason?: NonNullable<AgentChatBody['resumeReason']> }
  canvasContext?: string
  diagramId?: string
  currentUrl?: string | null
  slackThread?: { teamId: string; channelId: string; threadTs: string }
  /** Answers in a Slack, Lark or Discord thread, so it also takes their queued messages. */
  channelTurn?: boolean
  /** Background shown to the model beside this turn's message, never stored in it. */
  turnContext?: string
  /** A headless caller that puts its own messages back on the queue when the runtime refuses. */
  clientResendsRefusal?: boolean
  /** A headless caller that puts its messages back while its agent is out of usage. */
  waitsOutUsage?: boolean
  /** The queued message a headless turn runs, for the one that goes on if a limit cuts it. */
  startedBy?: PendingUserMessage
  /** How many more messages a headless turn runs with that one. */
  startedWith?: number
  /** The message this turn runs: a refusal puts it at the head of the session queue. */
  queued?: PendingUserMessage
  /** `queued` was sent just now and never waited there, so a Stop is aimed at it. */
  direct?: boolean
  onComputerWaitAccepted?: () => Promise<void>
  onRunHandoff?: (next: AgentRun) => void
  /** The connection dropped with the turn left to the runtime. */
  onPromptLost?: (prompt: LostPrompt) => void
  /** The connection dropped after the agent had acted: nothing of the turn is sent again. */
  onCutAfterActing?: () => void
  /** The usage the runtime reported for this turn, for per-turn accounting. */
  onTurnUsage?: (report: TurnUsageReport) => void
}

/**
 * A send launched from the queue stays there, listed and able to be taken back,
 * until its agent starts answering: then the turn takes it. Taken back before
 * that, the turn stops.
 */
export function queuedHandOff(turn: PreviewChatTurnArgs, state: PreviewRunState) {
  const queued = turn.direct ? undefined : turn.queued
  let taken: Promise<boolean> | undefined
  let superseded = false
  let delivered = false

  return {
    /**
     * The agent is about to get the prompt. False when another turn already gave it these. Asked
     * again when the line dropped before the prompt was written: they are still this turn's.
     */
    deliver: async () => {
      if (delivered) return true
      delivered = await deliverHeld({
        userId: turn.userId,
        sessionId: turn.sessionId,
        // A held send has its own receipt (computer-wait).
        queued: queued?.computerWait ? undefined : queued,
        inputs: turnInputMessages(turn.messages).map((message) => message.id),
      })

      superseded = !delivered
      if (superseded) state.current().abortController.abort()

      return delivered
    },
    /** The agent answered or asked: the turn takes the send. True when it did. */
    take: () => {
      if (!queued) return Promise.resolve(false)
      if (taken) return taken
      taken = takePendingUserMessages(turn.userId, turn.sessionId, [queued], 'delivered').then(
        (took) => {
          if (took.length === 0) state.current().abortController.abort()

          return took.length > 0
        },
      )

      return taken
    },
    /** A send lost before its prompt waits out the redial, as other messages do. */
    waitsOutRedial: (error: unknown) =>
      !state.signal.aborted && lostSendSince(error, turn.queued) !== undefined,
    /** requeueUnsent; a send this turn took from the queue is put back. */
    requeue: async (
      carried: PendingUserMessage[],
      steered: UIMessage[],
      stopped = false,
      error?: unknown,
    ) =>
      superseded ||
      (await requeueUnsent(turn, carried, steered, stopped, error, taken ? await taken : false)),
  }
}

/**
 * The agent never received this turn's messages: the runtime refused them, or
 * the turn was stopped before its prompt went out. What the turn took from the
 * queue waits there again instead of being recorded as read. True when the
 * message that started the turn went back too, leaving nothing to record.
 *
 * A stopped direct send does not go back: it would run once the queue retried.
 * A message that waited in the queue does, as the Stop may have been pressed
 * for the turn ahead of it. Refused for usage, it says so until its next try.
 */
export async function requeueUnsent(
  turn: Pick<
    PreviewChatTurnArgs,
    'userId' | 'teamId' | 'sessionId' | 'queued' | 'direct' | 'endpoint'
  >,
  carried: PendingUserMessage[],
  steered: UIMessage[],
  stopped = false,
  error?: unknown,
  handedOff = false,
): Promise<boolean> {
  const queued = stopped && turn.direct ? undefined : turn.queued
  const { teamId, userId, endpoint } = turn
  const usage = outOfUsageUntilReset(error) && {
    until: await usageResetsAtOf({ teamId, userId, runtimeId: endpoint.runtimeId }).catch(
      (): undefined => undefined,
    ),
  }

  // A send that never left the queue is counted where it waits, unless taken back.
  const waiting = Boolean(queued) && !turn.direct && !handedOff

  await requeueTurnQueue(turn.userId, turn.sessionId, carried, queued, {
    usage,
    memory: refusedForMemory(error),
    waiting,
    offlineSince: lostSendSince(error, queued),
  })
  steered.length = 0
  // A copy left behind still runs on the retry (turn-history), so a failed removal only shows it.
  await unstoreRequeuedMessages({
    sessionId: turn.sessionId,
    ownerUserId: turn.userId,
    teamId,
    messageIds: [...(queued ? [queued.id] : []), ...carried.map((entry) => entry.id)],
  }).catch(() => {})

  return Boolean(queued)
}

/**
 * Set when the runtime connection dropped mid-turn and the turn was left to it; `-after-tools`
 * when the turn had already run a tool, which sending it again would run a second time.
 * `cancelled` when it was stopped: not a finished turn, so nothing reminds its agent to answer.
 */
export type TurnEnd =
  | 'connection-lost'
  | 'connection-lost-after-tools'
  | 'local-connection-lost'
  | 'cancelled'
  | undefined

export type PreviewRunState = {
  current: () => AgentRun
  /** Aborts when whichever run currently owns the stream is aborted. */
  signal: AbortSignal
  /** Whether the stream was handed off at least once (the original run is finished). */
  handedOff: () => boolean
  emit: (frame: Record<string, unknown>) => void
  onPause: (wait: PreviewWait) => void
  /** Moves the turn onto the decider's stream; true when a new run took over. */
  onResume: (decision: PreviewDecision) => boolean
  consumeFrames: (consumer: PreviewFrameConsumer) => void
  /** Closes the current run normally (turn-complete, done, finish). */
  finish: () => void
  /** Drops the frame-bridge subscription without closing the run. */
  unbind: () => void
}

export function createPreviewRunState(args: {
  run: AgentRun
  userId: string
  sessionId: string
  observeFrame?: PreviewFrameConsumer
}): PreviewRunState {
  let current = args.run
  let handedOff = false
  let over = false
  let frameConsumer: PreviewFrameConsumer | undefined
  const unbindFrames = bindPreviewRunFrameBridge(
    () => current,
    args.userId,
    args.sessionId,
    (frame) => {
      return frameConsumer?.(frame) || args.observeFrame?.(frame) || current.done
    },
  )
  // A finished run is kept for an hour: still followed, it would keep its whole turn with it.
  const following = new AbortController()
  const unbind = () => {
    over = true
    following.abort()
    unbindFrames()
  }
  const turnAbort = new AbortController()
  const follow = (run: AgentRun) => {
    const { signal } = run.abortController

    // A Stop that came while the turn was being saved has already fired its event.
    if (signal.aborted) turnAbort.abort(signal.reason)
    else
      signal.addEventListener(
        'abort',
        () => {
          turnAbort.abort(signal.reason)
        },
        { once: true, signal: following.signal },
      )
  }

  follow(current)

  const emit = (frame: Record<string, unknown>) => {
    if (args.observeFrame?.(frame)) return
    appendAgentRunFrame(current, `data: ${JSON.stringify({ ...frame, emittedAt: Date.now() })}\n\n`)
  }
  const close = () => {
    appendAgentRunTurnComplete(current)
    appendAgentRunDone(current)
    finishAgentRun(current)
  }

  return {
    current: () => current,
    signal: turnAbort.signal,
    handedOff: () => handedOff,
    emit,
    consumeFrames: (consumer) => {
      frameConsumer = consumer
    },
    onPause: (wait) => {
      if (current.done) return
      // The desktop reads the parked card from the last assistant message once
      // the stream ends; client tools additionally report the classic finish.
      current.lastFinishReason = wait.kind === 'client-tool' ? 'tool-calls' : 'stop'
      current.awaitingDecision = wait.kind
      close()
    },
    onResume: (decision) => {
      // Answered as its turn ended: nobody would close the run it opens, and the chat would wait on it.
      if (over) return false
      if (!current.done) {
        if (!decision.streamId) return false
        current.lastFinishReason = 'stop'
        close()
      }
      const next = createAgentRun(
        args.userId,
        args.sessionId,
        decision.streamId ?? randomUUID(),
        current.trace,
        { executionId: current.executionId, humanTurn: current.humanTurn },
      )

      registerAgentRun(next)
      follow(next)
      current = next
      handedOff = true
      appendAgentRunPhase(next, 'thinking')

      return true
    },
    finish: () => {
      unbind()
      if (current.done) return
      current.lastFinishReason = 'stop'
      close()
    },
    unbind,
  }
}

export { createPreviewToolLog } from './chat-preview-tool-log'
