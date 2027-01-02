// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import './chat-preview-autonomous-runs'

import { isAutomationQueueEntry } from '@/lib/agent/automation-input'
import { recordLocalRuntimeTurn } from '@/lib/agent/devices/local-runtime/activity'
import { journalTurnTools } from '@/lib/agent/journal-capture'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { stoppedRuntimeConnection } from '@/lib/agent/session-stopped'
import { takeSteerSender } from '@/lib/agent/steer-senders'
import {
  previewRuntimeObservability,
  runClaudeCodePreviewPrompt,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import { withoutEmptyTurnSentinel } from '@/lib/claude-code-preview/codex-turn-failure'
import { isEmptyTurnText } from '@/lib/claude-code-preview/empty-turn'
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
import { awaitPreparedAgent } from '@/mexerica/agent-preparing/wait'
import { automationRun } from '@/mexerica/automation-permissions/decide'
import { watchOutside } from '@/mexerica/act-alone/outside'
import { watchActing } from '@/mexerica/acted-turn/watch'
import { runPackageRoutinePrompt } from '@/mexerica/bot-packages/routine-runtime'
import { appendPackCatalog } from '@/mexerica/bot-packs/prompt'
import { chromeConnected } from '@/mexerica/chrome-extension/links'
import {
  authorizeComputerWaitPrompt,
  COMPUTER_WAIT_EXPIRED_RPC,
} from '@/mexerica/computer-wait/dispatch'
import {
  markComputerWaitDispatched,
  settleComputerWait,
} from '@/mexerica/computer-wait/transitions'
import { CUT_STOP_REASON } from '@/mexerica/cut-reply/cut'
import { pauseWhenShown } from '@/mexerica/decision-cards/pause-when-shown'
import { pushedRequests } from '@/mexerica/decision-cards/pushed-requests'
import { tryNextModel } from '@/mexerica/first-model/next-model'
import { isPublicSearchNotice } from '@/mexerica/engine/public-search-notice'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'
import { agentHostAway } from '@/lib/claude-code-preview/openab-acp-connect'
import {
  OpenAbConnectionLostError,
  OpenAbRpcError,
} from '@/lib/claude-code-preview/openab-acp-errors'
import { brandPreparedTurn, brandSystemPrompt } from '@/mexerica/model-brand'
import { IDLE_COMPACTION_SOURCE, isCompactCommandText } from '@/mexerica/idle-compaction/policy'
import { compactionStep } from '@/mexerica/manual-compaction/outcome'
import { observeElicitationTurnFrame } from '@/mexerica/mcp-extras/watchdog-registry'
import { noNewsReason } from '@/mexerica/news-only/turn'
import { observeRunProof } from '@/mexerica/run-proof/observe'
import { callsById } from '@/mexerica/dispatched-tool/repeated-id'
import { observeTodoAdoption } from '@/mexerica/todo-policy/adoption'
import { askPlanAgain, isPlan, planReady } from '@/mexerica/plan-first/stages'
import { projectFolderForTurn } from '@/mexerica/projects/agent-folder'
import { putBackHeld } from '@/mexerica/queue-delivery/holds'
import { TriggerTimedOut } from '@/mexerica/trigger-timeout'
import { createTurnRepeatGuard, turnQuietFrame } from '@/mexerica/turn-guards/frames'
import { assertNotBlocked } from '@/mexerica/account-standing'
import { admitTurnToPause, startedByPerson } from '@/mexerica/turn-pause/admission'
import { turnPausing } from '@/mexerica/turn-pause/turn-wiring'
import { restartedToolText } from '@/mexerica/turn-restart/tool-text'
import { runTurnKey } from '@/mexerica/turn-undo/reply-key'
import { watchTurnExecution } from '@/mexerica/work-executor/turn'

import { previewTurnAccess, renewPreviewTurnEnv } from './chat-preview-access'
import { finishAnsweredTurn } from './chat-preview-empty-reply'
import { persistHandedOffPreviewTurn, persistInterruptedPreviewTurn } from './chat-preview-finish'
import { installPreviewFrameConsumer } from './chat-preview-frame-consumer'
import {
  CONNECTION_LOST_TOOL_ERROR,
  HANDED_OFF,
  handedOff,
  lostToReattach,
  lostToRevocation,
  lostUnanswered,
  stopWhenRevoked,
} from './chat-preview-handoff'
import { reportLostPrompt } from './chat-preview-lost'
import { turnPermissions } from './chat-preview-permission'
import { createPreviewPlanDisplay, isPlanStep, ranToolCount } from './chat-preview-plan'
import { carriedUserMessages, preparePreviewTurn } from './chat-preview-prepare'
import { createPreviewRunState, createPreviewToolLog, queuedHandOff } from './chat-preview-run'
import { continueAfterLimit } from '@/mexerica/limit-continuation/continue'
import { sayMovedOn } from '@/mexerica/limit-continuation/moved'
import { answerAgain, askAgainLater } from '@/mexerica/answer-again/again'
import { isLimitNote } from '@/mexerica/limit-continuation/note'
import { watchNativeReads } from '@/mexerica/outside-check/native-reads'
import { handlePreviewToolUpdate, trackSteerCutOff } from './chat-preview-tool-update'
import { appendAgentRunError, appendAgentRunPhase } from './run-frames'
import { appendAgentRunTurnStart, turnInputMessages } from './turn-start-frame'
import { turnSnapshots } from './turn-snapshots'

import type { PreviewChatTurnArgs, TurnEnd } from './chat-preview-run'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type { CompactionEvidence } from '@/mexerica/manual-compaction/outcome'
import type { UIMessage } from 'ai'

export type { PreviewChatTurnArgs } from './chat-preview-run'

export function isHeadlessPublicSearch(
  messages: UIMessage[],
  conversation: AgentConversation | null,
  compact: boolean,
) {
  const search = turnInputMessages(messages).some(({ metadata }) =>
    isPublicSearchNotice(parseMessageMetadata(metadata)),
  )

  if (
    search &&
    (compact || conversation?.agentRuntime !== 'mexerica-engine' || conversation.archivedAt)
  )
    throw publicSearchUnavailable()

  return search
}

export async function runClaudeCodePreviewChatTurn(args: PreviewChatTurnArgs): Promise<TurnEnd> {
  const { run, sessionId, teamId, userId } = args
  const actorUserId = args.actorUserId ?? userId

  // Asked with the run already registered, so a block set meanwhile either is seen here or stops it.
  await assertNotBlocked(userId, actorUserId)
  // A message typed in the signed-in app ends a pause; any other start waits for the person's
  // decision, and a channel's post or a Bot's turn is never taken for it (MEP-1574).
  await admitTurnToPause({
    sessionId,
    actorUserId,
    byPerson: startedByPerson(args),
    source: args.turnSource,
    input: args.messages.at(-1),
  })
  const compact = args.turnSource === IDLE_COMPACTION_SOURCE

  const planReopened = !compact && (await askPlanAgain(sessionId, args.humanTurn === true))
  const requestId = run.trace?.requestId ?? randomUUID()
  // Cryptographic server-generated execution id per turn (never derived from X-Request-Id; MEP-900).
  // Mexerica (MEP-2052): the run's own, so its record, session and lease all name the same turn.
  const executionId = run.executionId ?? randomUUID()
  const startedAt = Date.now()
  const acc = { text: '', reasoning: '' }
  const execution = watchTurnExecution(
    {
      sessionId,
      teamId,
      userId,
      runtimeId: args.endpoint.runtimeId,
      startedAt: new Date(startedAt),
      // A compaction is housekeeping, not the work's turn.
      skip: compact || Boolean(args.onManualCompaction),
      key: executionId,
    },
    args.onTurnUsage,
  )
  const orderedParts = createPreviewAssistantPartAccumulator()
  const toolLog = createPreviewToolLog()
  const calls = callsById(args.endpoint.provider, toolLog.states)
  const journal = journalTurnTools(
    {
      userId: actorUserId,
      teamId,
      conversationId: sessionId,
      requestId: executionId,
      streamId: run.streamId,
      modelId: '',
    },
    toolLog.list,
  )
  const proof = observeRunProof(run.channelIds)
  const repeats = createTurnRepeatGuard((frame) => {
    state.emit(frame)
  }, args.observeRepeatedFailures)
  const pausing = turnPausing({
    teamId,
    userId,
    actorUserId,
    sessionId,
    turnKey: requestId,
    channelIds: run.channelIds ?? [],
    inputs: turnInputMessages(args.messages),
    // Nobody is there to decide a headless or scheduled run: it keeps only the warnings.
    unattended: Boolean(
      args.observeRepeatedFailures || args.scheduledTriggerId || args.isolatedAutomation,
    ),
    clientCanDecide: args.turnPauseClient === true,
    state: () => state,
  })
  const cards = pauseWhenShown((wait) => {
    state.onPause(wait)
  })
  const state = createPreviewRunState({
    run,
    userId,
    sessionId,
    observeFrame: (frame) => {
      if (frame.type === 'tool-approval-request' || frame.type === 'mcp-elicitation-state') {
        repeats.stopFailures()
        observeElicitationTurnFrame(teamId, sessionId, frame)
      }
      pausing.frame(frame)

      return cards.frame(frame, state.current().done)
    },
  })

  // Mexerica (MEP-1981): the app says how it ended; what the agent writes meanwhile is no reply.
  if (args.onManualCompaction) state.emit = () => {}
  let compacting: CompactionEvidence['step']

  state.signal.addEventListener('abort', repeats.stopFailures, { once: true })
  const tracking = turnSnapshots(run, { sessionId, runtimeId: args.endpoint.runtimeId })
  const diagnostic = createTurnDiagnostics(
    { streamId: run.streamId, startedAt, runtimeId: args.endpoint.runtimeId },
    () => ({
      ...previewRuntimeObservability(teamId, args.endpoint.provider, [args.endpoint.url]),
      toolSteps: () => toolLog.list().filter((step) => !isPlanStep(step)),
      aborted: state.signal.aborted,
    }),
  )
  const pauses = new AbortController()
  const lost = new AbortController()
  const steered: UIMessage[] = []
  const steer = trackSteerCutOff(state.emit, toolLog)
  let spokenTo = false
  const handOff = queuedHandOff(args, state)
  const wait = args.queued?.computerWait
  const receipt: { deliveryId?: string; accepted?: Promise<void | boolean> } = {}

  appendAgentRunPhase(run, 'connecting-model')
  const [prepared, desktops] = await Promise.all([
    awaitPreparedAgent(args.endpoint, {
      signal: state.signal,
      locale: args.locale,
      onWaiting: () => appendAgentRunPhase(run, 'preparing-tools'),
    })
      .then(() => preparePreviewTurn(args, executionId))
      .then(brandPreparedTurn)
      .catch(async (error: unknown) => {
        // What it folded in goes back; what started it is its caller's.
        await putBackHeld(userId, sessionId, new Set(args.messages.map((message) => message.id)))
        throw error
      }),
    tracking,
  ])
  const clearActiveTurn = (options?: { preserveHandoff?: boolean }) =>
    prepared.clearActiveTurn(options)

  if (isCompactCommandText(prepared.text)) execution.skip()

  if (args.observeRepeatedFailures && !prepared.carried.every(isAutomationQueueEntry))
    repeats.stopFailures()

  installPreviewFrameConsumer(state, toolLog, prepared.memory, orderedParts)

  const access = await previewTurnAccess(args, prepared, () => state.unbind(), executionId)
  const isolated = Boolean(prepared.publicSearchRevision)

  if (isolated || compact || isCompactCommandText(prepared.text)) pausing.dispose()
  const todoAdoption =
    isolated || compact || isCompactCommandText(prepared.text)
      ? undefined
      : observeTodoAdoption({ teamId, sessionId, userId }, state.emit)

  if (args.endpoint.local)
    void recordLocalRuntimeTurn({
      ownerUserId: args.endpoint.local.userId,
      deviceId: args.endpoint.local.deviceId,
      teamId,
      sessionId,
      actorUserId,
    })
  steered.push(...carriedUserMessages(prepared.carriedForTurn ?? prepared.carried))
  const automation = automationRun(args, prepared.carried.length > 0)

  appendAgentRunPhase(run, 'thinking')
  const adopt = (decision: PreviewDecision) => {
    if (state.onResume(decision)) {
      cards.resumed(state.emit)
      args.onRunHandoff?.(state.current())
    }
  }

  const pushed = pushedRequests()

  void watchPreviewTurnPauses({
    userId,
    sessionId,
    pushed,
    signal: pauses.signal,
    onPause: (wait) => {
      repeats.stopFailures()
      pausing.decision(wait.waitId, false)
      cards.waiting(wait)
    },
    onAnswered: cards.answered,
    onResume: (wait, decision) => {
      pausing.decision(wait.waitId, true)
      adopt(decision)
    },
  })

  const plan = createPreviewPlanDisplay(state.emit, toolLog)
  const acting = watchActing()
  const nativeReads = watchNativeReads(
    { sessionId, userId: actorUserId, conversationOwnerUserId: userId },
    (update) => handlePreviewToolUpdate(state.emit, toolLog, update),
  )
  const outside = args.actionUndo
    ? watchOutside(
        { teamId, userId, turnKey: executionId },
        Boolean(args.resume) ||
          prepared.carried.length > 0 ||
          (await chromeConnected(userId, teamId)) ||
          turnInputMessages(args.messages).some(({ parts }) =>
            parts.some(({ type }) => type !== 'text' && type !== 'data-sticker'),
          ),
      )
    : undefined

  await outside?.started
  const handleTool = (update: Parameters<typeof handlePreviewToolUpdate>[2]) => {
    calls.tool(update)
    acting.tool(update)
    repeats.tool(update)
    proof.tool(update)
    pausing.tool(update)
    outside?.tool(update)
    todoAdoption?.observe(update)
    handlePreviewToolUpdate(state.emit, toolLog, update)
    nativeReads.tool(update)
    journal.tool(update)
    plan.observe(update)
    if (toolLog.list().some((step) => step.toolCallId === update.toolCallId)) {
      orderedParts.appendTool(update.toolCallId)
    }
  }
  const systemPrompt = appendPackCatalog(
    appendMcpServerNotices(brandSystemPrompt(prepared.systemPrompt), access.notices),
    access.packCatalog,
  )
  const captureCompletionSnapshot = !isolated && !args.resume && actorUserId === userId
  const engineTopicRelay =
    args.endpoint.provider === 'mexerica-engine'
      ? prepared.accessOptions.engine?.botTopicRelay
      : undefined
  const runPrompt = prepared.accessOptions?.routineConnections
    ? runPackageRoutinePrompt
    : runClaudeCodePreviewPrompt
  const promptOnce = () =>
    runPrompt({
      teamId,
      conversationId: sessionId,
      userId: actorUserId,
      conversationOwnerUserId: userId,
      turnKey: executionId,
      turnOrigin: args.origin,
      turnHuman: args.humanTurn,
      ...(args.turnSource === 'agent.thread' && !args.resume && !prepared.carried.length
        ? { delegationInputId: args.messages.at(-1)?.id }
        : {}),
      undoKey: runTurnKey(run),
      ownRequest: prepared.ownRequest,
      openingProjectRequest: prepared.openingProjectRequest,
      engineTopicRelay,
      triggerTimeoutMs: args.triggerTimeoutMs,
      locale: args.locale,
      message: prepared.message,
      text: prepared.text,
      ...(isLimitNote(args.messages.at(-1)?.id) ? { continuesCutTurn: true as const } : {}),
      executionId,
      captureCompletionSnapshot,
      ...(compact ? { compaction: { target: args.compactionTarget } } : {}),
      personalMemory: prepared.personalMemory,
      projectMemory:
        prepared.accessOptions?.routineConnections ||
        prepared.publicSearchRevision ||
        engineTopicRelay?.scope === 'answer' ||
        engineTopicRelay?.scope === 'topic'
          ? undefined
          : projectGrantForTurn(args, executionId, prepared.carried.length),
      projectFolder: projectFolderForTurn(args, executionId, prepared.carried.length),
      attachments: prepared.attachments,
      freshDriveEdit: prepared.freshDriveEdit,
      freshSessionMessage: prepared.freshSessionMessage,
      endpoint: args.endpoint,
      publicSearchRevision: prepared.publicSearchRevision,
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
      beforePrompt: args.onManualCompaction
        ? async () => {
            const delivered = await handOff.deliver()

            // From here on the agent may compact, whatever becomes of its answer.
            if (delivered) args.onManualCompaction?.({ text: '' })

            return delivered
          }
        : handOff.deliver,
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
            void handOff.take()
          }
        : undefined,
      onTextDelta: (delta, metadata) => {
        diagnostic.progress()
        void handOff.take()
        steer.observe()
        acc.text += delta
        if (orderedParts.appendText(delta, metadata)) {
          state.emit({ type: 'text-start', messageId: metadata?.messageId, phase: metadata?.phase })
        }
        state.emit({ type: 'text-delta', delta })
      },
      onAgentUpdate: (update) => {
        compacting = compactionStep(update) ?? compacting
        if (update.kind === 'turn-quiet') {
          // A paused turn's stream already ended; its card owns the wait.
          if (!state.current().done) state.emit(turnQuietFrame(update))

          return
        }
        if (update.kind === 'runtime-state') {
          pushed.heard(update.snapshot.requests)
          if (update.snapshot.requests?.length) repeats.stopFailures()
          pausing.requests(update.snapshot.requests?.length ?? 0)
          diagnostic.observe()
          state.emit({ type: 'runtime-state', snapshot: desktops.with(update.snapshot) })

          return
        }
        if (!consumeTurnUsage(update, execution.usage)) return
        steer.observe(update)
        if (update.kind === 'steering') {
          spokenTo = true
          repeats.stopFailures()
          automation?.join()
          outside?.message()
          if (update.quiet) {
            orderedParts.breakForSteering()

            return
          }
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
        void handOff.take()
        if (update.kind === 'plan') {
          todoAdoption?.plan()
          orderedParts.appendTool(plan.show(update))

          return
        }
        if (update.kind === 'thought') {
          acc.reasoning += update.text
          orderedParts.appendReasoning(update.text)
          state.emit({ type: 'reasoning-delta', delta: update.text })

          return
        }
        handleTool(update)
      },
      onPermissionRequest: pausing.permission(
        turnPermissions(args, state, access.mcpServers, executionId, toolLog, {
          handleTool,
          asked: calls.asked,
          lost: lost.signal,
          onDecision: adopt,
          // Asking means the agent started on this send: it leaves the queue first.
          beforeAsk: handOff.take,
          ...(automation ? { automation } : {}),
        }),
      ),
    })

  // Mexerica (MEP-1981): a compaction's command and output are no messages, however it ends.
  const persistInterrupted = async (error: unknown, next?: string) =>
    !compact &&
    persistInterruptedPreviewTurn({
      ...args,
      run: state.current(),
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: withoutEmptyTurnSentinel([
        ...proof.parts(),
        ...orderedParts.materialize(interruptToolSteps(toolLog.list())),
      ]),
      toolSteps: toolLog.list(),
      finalStepStart: 0,
      steered,
      error,
      ...(next ? { next } : {}),
      diagnostics: await diagnostic.finish(error),
      emit: state.emit,
      provider: args.endpoint.provider ?? 'claude-code',
    })
  const persistHandedOff = (toolError: string) =>
    !compact &&
    persistHandedOffPreviewTurn({
      ...args,
      run: state.current(),
      provider: args.endpoint.provider ?? 'claude-code',
      orderedParts: [
        ...proof.parts({ continues: true }),
        ...orderedParts.materialize(interruptToolSteps(toolLog.list(), toolError)),
      ],
      steered,
    })
  const sent = promptOnce().then((result) =>
    stopWhenRevoked(result, state.current().abortController, sessionId, executionId),
  )
  const prompt = sent.catch(async (error): ReturnType<typeof promptOnce> => {
    const current = state.current()

    if (
      state.handedOff() ||
      !args.endpoint.local ||
      !(
        (await stoppedRuntimeConnection(error, current)) ||
        (await lostToRevocation(error, sessionId, executionId))
      )
    )
      throw error
    current.abortController.abort()

    return { stopReason: 'cancelled' }
  })

  void prompt.then(repeats.clear, repeats.clear)
  void prompt.then(pausing.dispose, pausing.dispose)
  void prompt.then(journal.end, journal.end)

  try {
    if ((await Promise.race([prompt, handedOff(state.signal)])) === HANDED_OFF) {
      pauses.abort()
      state.unbind()
      // The turn runs on here until shutdown hands it on with this replica's connection.
      prompt.catch(() => {})
      void journal.end()
      await receipt.accepted
      if (!wait || receipt.accepted) {
        await execution.handOff()
        await persistHandedOff(restartedToolText(args.locale))
      }
      await clearActiveTurn({ preserveHandoff: true })

      return
    }
  } catch (err) {
    pauses.abort()
    await receipt.accepted
    const cutTurn = {
      userId,
      actorUserId,
      teamId,
      sessionId,
      runtimeId: args.endpoint.runtimeId,
      locale: args.locale,
      turnKey: executionId,
      startedAt: new Date(startedAt),
    }
    const cut = () => ({
      message: args.queued ?? args.startedBy,
      others: prepared.carried.length + steered.length + (args.startedWith ?? 0),
      tools: toolLog.list().length + Number(acting.acted()),
    })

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
    const unanswered =
      Boolean(args.queued && args.endpoint.local) &&
      !compact &&
      !wait &&
      lostUnanswered(err, state.signal)

    if (!isolated && (unanswered || lostToReattach(err, state.signal))) {
      lost.abort(new RunHandoff('connection lost'))
      if (!wait || receipt.accepted) await execution.handOff()
      await persistHandedOff(CONNECTION_LOST_TOOL_ERROR)
      // A held send has its own receipt (computer-wait).
      if (!compact && !wait)
        await reportLostPrompt(args, handOff, {
          id: executionId,
          sentAt: new Date(startedAt),
          ...(err instanceof OpenAbConnectionLostError ? { sentTo: err.sentTo } : {}),
          carried: prepared.carried,
          askAgain: askAgainLater(cutTurn, cut()),
        })
      await clearActiveTurn({ preserveHandoff: true })
      state.finish()

      if (args.endpoint.local) return 'local-connection-lost'
      if (acting.acted()) args.onCutAfterActing?.()

      return ranToolCount(toolLog.list()) ? 'connection-lost-after-tools' : 'connection-lost'
    }
    await noteOutdated(err, args.endpoint.local)
    const timedOut = err instanceof TriggerTimedOut
    const redialing = !compact && !isolated && !wait && handOff.waitsOutRedial(err)
    // Read first: a turn that acted is marked even where nothing below sends it again.
    const made = { ...acc, tools: ranToolCount(toolLog.list()), acted: acting.acted() }

    if (!compact && !timedOut && !isolated && !state.signal.aborted)
      await tryNextModel(err, made, { sessionId, teamId, channelIds: run.channelIds })
    const sentAgain = !compact && resentAfter(err, args, made)
    const resent =
      redialing ||
      (!compact &&
        !timedOut &&
        !isolated &&
        !receipt.deliveryId &&
        (Boolean(
          wait &&
          Date.now() < Date.parse(wait.expiresAt) &&
          (agentHostAway(err) || err instanceof OpenAbConnectionLostError),
        ) ||
          sentAgain))
    const requeued = resent && (await handOff.requeue(prepared.carried, steered, false, err))
    let cutReply: Awaited<ReturnType<typeof persistInterrupted>> = false

    // A send that will be sent again, or that no computer took, never ran.
    if (!resent && (!wait || receipt.accepted)) {
      cutReply = await persistInterrupted(
        err,
        compact || timedOut || isolated || state.signal.aborted
          ? undefined
          : ((await answerAgain(cutTurn, cut(), err)) ??
              (await continueAfterLimit(
                cutTurn,
                args.queued ?? args.startedBy,
                toolLog.list().filter((step) => !isPlanStep(step)),
                err,
              ))),
      )
      execution.end(state.signal.aborted ? 'interrupted' : 'failed')
    }

    state.unbind()
    await clearActiveTurn()
    const handedOn =
      !compact &&
      !timedOut &&
      !isolated &&
      !wait &&
      !redialing &&
      !state.handedOff() &&
      (await fallBackAfterFailure(sessionId, err, actorUserId))

    if (handedOn && cutReply)
      await sayMovedOn(
        cutReply,
        { userId, actorUserId, teamId, sessionId, locale: args.locale },
        state.emit,
      )
    // Handoff errors belong to the continuation; the original run is closed.
    if (timedOut || !state.handedOff()) throw queuedRefusal(err, requeued)
    appendAgentRunError(state.current(), queuedRefusal(err, requeued))
    state.finish()

    return
  }
  if (state.signal.aborted && !(state.signal.reason instanceof RunHandoff)) {
    pauses.abort()
    try {
      if (wait) {
        await receipt.accepted
        if (receipt.accepted) {
          execution.end('interrupted')
          await persistInterrupted(state.signal.reason)
        }
      } else if (
        prepared.publicSearchRevision ||
        !(await prompt).unsent ||
        !(await handOff.requeue(prepared.carried, steered, true))
      ) {
        execution.end('interrupted')
        await persistInterrupted(state.signal.reason)
      }
    } finally {
      await clearActiveTurn()
    }
    state.finish()

    return 'cancelled'
  }
  pauses.abort()
  if (wait && !receipt.accepted) throw new Error('The runtime did not acknowledge the held message')
  await receipt.accepted
  const completed = await prompt
  const cancelled = completed.stopReason === 'cancelled'

  if (!completed.unsent)
    execution.end(completed.stopReason === 'end_turn' ? 'normal' : 'interrupted')

  if (compact && cancelled) {
    await clearActiveTurn()
    state.finish()

    return 'cancelled'
  }
  if (args.onManualCompaction) {
    const usage = (await completed.completionSnapshot)?.contextUsage

    await clearActiveTurn()
    state.finish()
    if (completed.stopReason === 'end_turn')
      args.onManualCompaction({ text: acc.text, step: compacting, usage })

    return
  }
  await todoAdoption?.flush()
  const cut = completed.stopReason === CUT_STOP_REASON && !compact
  const steps = cut ? interruptToolSteps(toolLog.list()) : toolLog.list()

  if (
    !compact &&
    !isCompactCommandText(prepared.text) &&
    completed.stopReason === 'end_turn' &&
    !isEmptyTurnText(acc.text)
  )
    await prepared.openPromptSuggestion()
  const [input] = turnInputMessages(args.messages)

  // Work that woke the Agent and left it silent changed nothing: the plan already read still stands.
  const planStands = planReopened && args.humanTurn !== true && isEmptyTurnText(acc.text)

  if (completed.stopReason === 'end_turn' && (planStands || isPlan(acc.text)))
    await planReady(sessionId)
  await nativeReads.settled()

  // Mexerica (MEP-1768): read before the turn closes, which is what tells people of it. Someone
  // who wrote or decided meanwhile is owed the usual ending.
  if (prepared.newsTurn && completed.stopReason === 'end_turn' && !spokenTo && !state.handedOff()) {
    const noNews = await noNewsReason(
      { sessionId, teamId, userId, turnKey: executionId },
      new Date(startedAt),
    )

    if (noNews) state.current().noNews = noNews
  }

  try {
    await finishAnsweredTurn({
      ...args,
      requestId,
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: [...proof.parts(), ...orderedParts.materialize(steps)],
      toolSteps: steps,
      ...(cut ? { cutFor: actorUserId } : {}),
      finalStepStart: 0,
      steered,
      memory: prepared.memory,
      emit: state.emit,
      onRuntimeComplete: state.finish,
      ...(prepared.bergaCorrection && completed.stopReason === 'end_turn' && !cut
        ? { bergaCorrectionReceipt: prepared.bergaCorrection.receipt }
        : {}),
      ...(completed.stopReason === 'end_turn' &&
      !compact &&
      !isolated &&
      !args.channelTurn &&
      !args.isolatedAutomation &&
      !isCompactCommandText(prepared.text)
        ? { answersPerson: { actorUserId } }
        : {}),
      provider: args.endpoint.provider ?? 'claude-code',
      ...(compact ? { messages: args.messages.slice(0, -1) } : {}),
      ...(input && completed.completionSnapshot && completed.stopReason === 'end_turn'
        ? {
            compaction: {
              turnId: input.id,
              lastTurnText: prepared.text,
              synthetic: compact || Boolean(args.scheduledTriggerId) || args.origin === 'trigger',
              snapshot: completed.completionSnapshot,
            },
          }
        : {}),
    })
  } finally {
    await clearActiveTurn()
  }
  state.finish()
  if (completed.stopReason === 'end_turn') args.run.ranToEnd = true

  // A Stop on the runtime settles the prompt without aborting this run.
  return cancelled ? 'cancelled' : undefined
}
