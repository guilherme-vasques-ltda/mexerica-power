// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import './chat-preview-autonomous-runs'

import { isAutomationQueueEntry } from '@/lib/agent/automation-input'
import { recordLocalRuntimeTurn } from '@/lib/agent/devices/local-runtime/activity'
import { takeSteerSender } from '@/lib/agent/steer-senders'
import {
  previewRuntimeObservability,
  runClaudeCodePreviewPrompt,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import { withoutEmptyTurnSentinel } from '@/lib/claude-code-preview/codex-turn-failure'
import { consumeTurnUsage } from '@/lib/claude-code-preview/preview-agent-update'
import {
  createPreviewAssistantPartAccumulator,
  interruptToolSteps,
} from '@/lib/claude-code-preview/preview-transcript'
import { watchPreviewTurnPauses } from '@/lib/claude-code-preview/preview-turn-pause'
import { projectGrantForTurn } from '@/lib/claude-code-preview/private-task'
import { fallBackAfterFailure } from '@/lib/claude-code-preview/runtime-fallback'
import { noteOutdated, queuedRefusal, resentAfter } from '@/lib/claude-code-preview/runtime-refusal'
import { steeringReceipt } from '@/lib/claude-code-preview/steering-receipt'
import { createTurnDiagnostics } from '@/lib/claude-code-preview/turn-diagnostics'
import { RunHandoff } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'
import { appendMcpServerNotices } from '@/lib/mcp/declaration-budget'
import {
  authorizeComputerWaitPrompt,
  COMPUTER_WAIT_EXPIRED_RPC,
} from '@/mexerica/computer-wait/dispatch'
import {
  markComputerWaitDispatched,
  settleComputerWait,
} from '@/mexerica/computer-wait/transitions'
import { agentHostAway } from '@/lib/claude-code-preview/openab-acp-connect'
import {
  OpenAbConnectionLostError,
  OpenAbRpcError,
} from '@/lib/claude-code-preview/openab-acp-errors'
import { brandPreparedTurn, brandSystemPrompt } from '@/mexerica/model-brand'
import { createTurnRepeatGuard, turnQuietFrame } from '@/mexerica/turn-guards/frames'
import { createWriteDoubtTracker } from '@/mexerica/turn-guards/write-doubt-lifecycle'

import { previewTurnAccess, renewPreviewTurnEnv } from './chat-preview-access'
import {
  finishPreviewTurn,
  persistHandedOffPreviewTurn,
  persistInterruptedPreviewTurn,
} from './chat-preview-finish'
import { installPreviewFrameConsumer } from './chat-preview-frame-consumer'
import {
  CONNECTION_LOST_TOOL_ERROR,
  HANDED_OFF,
  HANDED_OFF_TOOL_ERROR,
  handedOff,
  lostToReattach,
} from './chat-preview-handoff'
import { turnPermissions } from './chat-preview-permission'
import { carriedUserMessages, preparePreviewTurn } from './chat-preview-prepare'
import { createPreviewRunState, createPreviewToolLog, queuedHandOff } from './chat-preview-run'
import { handlePreviewToolUpdate, trackSteerCutOff } from './chat-preview-tool-update'
import { appendAgentRunError, appendAgentRunPhase } from './run-frames'
import { appendAgentRunTurnStart } from './turn-start-frame'
import { turnSnapshots } from './turn-snapshots'

import type { PreviewChatTurnArgs, TurnEnd } from './chat-preview-run'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type { UIMessage } from 'ai'

export type { PreviewChatTurnArgs } from './chat-preview-run'

export async function runClaudeCodePreviewChatTurn(args: PreviewChatTurnArgs): Promise<TurnEnd> {
  const { run, sessionId, teamId } = args
  const requestId = run.trace?.requestId ?? randomUUID()
  const writeDoubts = createWriteDoubtTracker({ teamId, sessionId, turnKey: requestId })

  try {
    return await runTrackedPreviewChatTurn(args, requestId, writeDoubts)
  } finally {
    writeDoubts.releaseTracking()
  }
}

async function runTrackedPreviewChatTurn(
  args: PreviewChatTurnArgs,
  requestId: string,
  writeDoubts: ReturnType<typeof createWriteDoubtTracker>,
): Promise<TurnEnd> {
  const { run, sessionId, teamId, userId } = args
  const actorUserId = args.actorUserId ?? userId
  const startedAt = Date.now()
  const acc = { text: '', reasoning: '' }
  const orderedParts = createPreviewAssistantPartAccumulator()
  const toolLog = createPreviewToolLog()
  const repeats = createTurnRepeatGuard((frame) => {
    state.emit(frame)
  }, args.observeRepeatedFailures)
  const state = createPreviewRunState({
    run,
    userId,
    sessionId,
    observeFrame: (frame) => {
      if (frame.type === 'tool-approval-request') repeats.stopFailures()
    },
  })

  state.signal.addEventListener('abort', repeats.stopFailures, { once: true })
  const tracking = turnSnapshots(run, { sessionId, runtimeId: args.endpoint.runtimeId })
  const diagnostic = createTurnDiagnostics(
    { streamId: run.streamId, startedAt, runtimeId: args.endpoint.runtimeId },
    () => ({
      ...previewRuntimeObservability(teamId, args.endpoint.provider, [args.endpoint.url]),
      toolSteps: () => toolLog.list(),
      aborted: state.signal.aborted,
    }),
  )
  const pauses = new AbortController()
  const steered: UIMessage[] = []
  const steer = trackSteerCutOff(state.emit, toolLog)
  const handOff = queuedHandOff(args, state)
  const wait = args.queued?.computerWait
  const receipt: { deliveryId?: string; accepted?: Promise<void | boolean> } = {}

  appendAgentRunPhase(run, 'connecting-model')
  const [prepared, desktops] = await Promise.all([
    preparePreviewTurn(args, requestId).then(brandPreparedTurn),
    tracking,
  ])
  const clearActiveTurn = () => prepared.clearActiveTurn()

  if (args.observeRepeatedFailures && !prepared.carried.every(isAutomationQueueEntry))
    repeats.stopFailures()

  installPreviewFrameConsumer(state, toolLog, prepared.memory)

  const access = await previewTurnAccess(args, prepared, () => state.unbind(), requestId)

  if (args.endpoint.local)
    void recordLocalRuntimeTurn({
      ownerUserId: args.endpoint.local.userId,
      deviceId: args.endpoint.local.deviceId,
      teamId,
      sessionId,
      actorUserId,
    })
  steered.push(...carriedUserMessages(prepared.carried))
  appendAgentRunPhase(run, 'thinking')
  const adopt = (decision: PreviewDecision) => {
    if (state.onResume(decision)) args.onRunHandoff?.(state.current())
  }

  void watchPreviewTurnPauses({
    userId,
    sessionId,
    signal: pauses.signal,
    onPause: (wait) => {
      repeats.stopFailures()
      state.onPause(wait)
    },
    onResume: (_wait, decision) => {
      adopt(decision)
    },
  })

  const handleTool = (update: Parameters<typeof handlePreviewToolUpdate>[2]) => {
    repeats.tool(update)
    handlePreviewToolUpdate(state.emit, toolLog, update)
    writeDoubts.onToolUpdate(update, toolLog.states.get(update.toolCallId))
    if (toolLog.list().some((step) => step.toolCallId === update.toolCallId)) {
      orderedParts.appendTool(update.toolCallId)
    }
  }
  const systemPrompt = appendMcpServerNotices(
    brandSystemPrompt(prepared.systemPrompt),
    access.notices,
  )
  const promptOnce = () =>
    runClaudeCodePreviewPrompt({
      teamId,
      conversationId: sessionId,
      userId: actorUserId,
      conversationOwnerUserId: userId,
      locale: args.locale,
      turnKey: requestId,
      message: prepared.message,
      text: prepared.text,
      personalMemory: prepared.personalMemory,
      projectMemory: projectGrantForTurn(args, requestId, prepared.carried.length),
      attachments: prepared.attachments,
      freshSessionMessage: prepared.freshSessionMessage,
      endpoint: args.endpoint,
      mcpServers: access.mcpServers,
      runtime: { provider: args.endpoint.provider ?? 'claude-code', env: access.runtimeEnv },
      renewRuntimeEnv: renewPreviewTurnEnv(args, prepared),
      ...(systemPrompt ? { systemPrompt } : {}),
      signal: state.signal,
      authorizeComputerWait:
        wait && args.queued
          ? async () => {
              const delivery = await authorizeComputerWaitPrompt(args.queued!, {
                sessionId,
                ownerUserId: userId,
                teamId,
                actorUserId,
                runtimeId: args.endpoint.runtimeId,
              })

              receipt.deliveryId = delivery.id

              return delivery
            }
          : undefined,
      onPromptAccepted: wait
        ? () => {
            if (!receipt.deliveryId) return
            appendAgentRunTurnStart(state.current(), args.messages)
            receipt.accepted = markComputerWaitDispatched(
              wait.waitId,
              receipt.deliveryId,
              new Date(),
              args.onComputerWaitAccepted,
            ).catch((error: unknown) =>
              logError('agent.computer_wait.receipt_persist_failed', error, {
                wait_id: wait.waitId,
              }),
            )
            handOff.take()
          }
        : undefined,
      onTextDelta: (delta, metadata) => {
        diagnostic.progress()
        handOff.take()
        steer.observe()
        acc.text += delta
        if (orderedParts.appendText(delta, metadata)) {
          state.emit({ type: 'text-start', messageId: metadata?.messageId, phase: metadata?.phase })
        }
        state.emit({ type: 'text-delta', delta })
      },
      onAgentUpdate: (update) => {
        if (update.kind === 'turn-quiet') {
          // A paused turn's stream already ended; its card owns the wait.
          if (!state.current().done) state.emit(turnQuietFrame(update))

          return
        }
        if (update.kind === 'runtime-state') {
          if (update.snapshot.requests?.length) repeats.stopFailures()
          diagnostic.observe()
          state.emit({ type: 'runtime-state', snapshot: desktops.with(update.snapshot) })

          return
        }
        if (!consumeTurnUsage(update, args.onTurnUsage)) return
        steer.observe(update)
        if (update.kind === 'steering') {
          repeats.stopFailures()
          // Placed in order now, attributed once its sender is read back by id.
          const placed = steeringReceipt(update.id, update.text)

          orderedParts.appendSteering(placed)
          void takeSteerSender(sessionId, update.id).then((metadata) => {
            const receipt = { ...placed, ...(metadata ? { metadata } : {}) }

            orderedParts.appendSteering(receipt)
            state.emit({ type: 'data-steering', data: receipt })
          })

          return
        }
        diagnostic.progress()
        handOff.take()
        if (update.kind === 'thought') {
          acc.reasoning += update.text
          orderedParts.appendReasoning(update.text)
          state.emit({ type: 'reasoning-delta', delta: update.text })

          return
        }
        handleTool(update)
      },
      onPermissionRequest: turnPermissions(args, state, access.mcpServers, toolLog, {
        handleTool,
        onDecision: adopt,
      }),
    })

  const persistInterrupted = async (error: unknown, promoteDoubts = true) => {
    if (promoteDoubts) await writeDoubts.onInterrupted(error, state.signal.aborted)

    return persistInterruptedPreviewTurn({
      ...args,
      run: state.current(),
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: withoutEmptyTurnSentinel(
        orderedParts.materialize(interruptToolSteps(toolLog.list())),
      ),
      toolSteps: toolLog.list(),
      finalStepStart: 0,
      steered,
      error,
      diagnostics: await diagnostic.finish(error),
      emit: state.emit,
      provider: args.endpoint.provider ?? 'claude-code',
    })
  }
  const prompt = promptOnce()

  void prompt.then(repeats.clear, repeats.clear)

  try {
    if ((await Promise.race([prompt, handedOff(state.signal)])) === HANDED_OFF) {
      pauses.abort()
      state.unbind()
      // The turn runs on here until shutdown hands it on with this replica's connection.
      prompt.catch(() => {})
      await writeDoubts.onHandedOff()
      await receipt.accepted
      if (!wait || receipt.accepted)
        await persistHandedOffPreviewTurn({
          ...args,
          provider: args.endpoint.provider ?? 'claude-code',
          run: state.current(),
          orderedParts: orderedParts.materialize(
            interruptToolSteps(toolLog.list(), HANDED_OFF_TOOL_ERROR),
          ),
          steered,
        })
      await clearActiveTurn()

      return
    }
  } catch (err) {
    pauses.abort()
    await receipt.accepted
    if (
      wait &&
      receipt.deliveryId &&
      err instanceof OpenAbRpcError &&
      err.code === COMPUTER_WAIT_EXPIRED_RPC
    )
      await settleComputerWait(
        wait.waitId,
        'expired',
        'computer_wait_deadline',
        new Date(),
        receipt.deliveryId,
      )
    if (lostToReattach(err, state.signal)) {
      await writeDoubts.onHandedOff()
      await persistHandedOffPreviewTurn({
        ...args,
        onLocalDisconnect: args.endpoint.local ? state.emit : undefined,
        run: state.current(),
        provider: args.endpoint.provider ?? 'claude-code',
        orderedParts: orderedParts.materialize(
          interruptToolSteps(toolLog.list(), CONNECTION_LOST_TOOL_ERROR),
        ),
        steered,
      })
      await clearActiveTurn()
      state.finish()

      if (args.endpoint.local) return 'local-connection-lost'

      return toolLog.list().length ? 'connection-lost-after-tools' : 'connection-lost'
    }
    await noteOutdated(err, args.endpoint.local)
    const resent =
      !receipt.deliveryId &&
      (Boolean(
        wait &&
        Date.now() < Date.parse(wait.expiresAt) &&
        (agentHostAway(err) || err instanceof OpenAbConnectionLostError),
      ) ||
        resentAfter(err, args, { ...acc, tools: toolLog.list().length }))

    await writeDoubts.onInterrupted(err, state.signal.aborted)
    const requeued = resent && (await handOff.requeue(prepared.carried, steered, false, err))

    if (!resent && (!wait || receipt.accepted)) await persistInterrupted(err, false)

    state.unbind()
    await clearActiveTurn()
    if (!wait && !state.handedOff()) await fallBackAfterFailure(sessionId, err, actorUserId)
    // Handoff errors belong to the continuation; the original run is closed.
    if (!state.handedOff()) throw queuedRefusal(err, requeued)
    appendAgentRunError(state.current(), queuedRefusal(err, requeued))
    state.finish()

    return
  }
  if (state.signal.aborted && !(state.signal.reason instanceof RunHandoff)) {
    pauses.abort()
    try {
      if (wait) {
        await receipt.accepted
        if (receipt.accepted) await persistInterrupted(state.signal.reason)
      } else if (
        !(await prompt).unsent ||
        !(await handOff.requeue(prepared.carried, steered, true))
      )
        await persistInterrupted(state.signal.reason)
    } finally {
      await clearActiveTurn()
    }
    state.finish()

    return
  }
  pauses.abort()
  if (wait && !receipt.accepted) throw new Error('The runtime did not acknowledge the held message')
  await receipt.accepted
  await prepared.openPromptSuggestion()
  try {
    await writeDoubts.onCleanFinish()
    await finishPreviewTurn({
      ...args,
      requestId,
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: orderedParts.materialize(toolLog.list()),
      toolSteps: toolLog.list(),
      finalStepStart: 0,
      steered,
      memory: prepared.memory,
      emit: state.emit,
      onRuntimeComplete: state.finish,
      provider: args.endpoint.provider ?? 'claude-code',
    })
  } finally {
    await clearActiveTurn()
  }
  state.finish()
}
