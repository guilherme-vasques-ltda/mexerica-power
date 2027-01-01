// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs for turns the runtime starts on its own (wakeups, background tasks, or
// a turn adopted from a replica that shut down) and their durable transcript.
import { randomUUID } from 'node:crypto'

import { wakeAfterTurn } from '@/lib/agent/channel-chat'
import { journalTurnTools } from '@/lib/agent/journal-capture'
import {
  setClaudeCodeAutonomousPermissionHandler,
  setClaudeCodeAutonomousUpdateHandler,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import { logError } from '@/lib/observability'
import { withoutCompactionReplies } from '@/mexerica/auto-compaction/handed-on'
import { withLostTurns } from '@/mexerica/berga/left-turn'
import { callsById } from '@/mexerica/dispatched-tool/repeated-id'
import { observeRunProof } from '@/mexerica/run-proof/observe'
import { createTurnRepeatGuard } from '@/mexerica/turn-guards/frames'

import { createClaudeCodeAutonomousUpdateHandler } from './chat-preview-autonomous'
import { registerBackgroundToolPersistence } from './chat-preview-background-tools'
import { createPreviewPlanDisplay } from './chat-preview-plan'
import { createPreviewRunState, createPreviewToolLog } from './chat-preview-run'
import { watchNativeReads } from '@/mexerica/outside-check/native-reads'
import { consumePreviewToolPresentation, handlePreviewToolUpdate } from './chat-preview-tool-update'
import { createAgentRun, registerAgentRun } from './run-registry'

import type { ClaudeCodeAutonomousContext } from '@/lib/claude-code-preview/agent-chat-runtime'

export const autonomous = createClaudeCodeAutonomousUpdateHandler({
  begin: (context: ClaudeCodeAutonomousContext, messageId: string) => {
    const streamId = randomUUID()
    const requestId = randomUUID()
    const run = createAgentRun(
      context.conversationOwnerUserId,
      context.conversationId,
      streamId,
      {
        requestId,
        userId: context.userId,
        sessionId: context.conversationId,
        teamId: context.teamId,
        streamId,
        route: 'claude-code/autonomous',
        method: 'RUNTIME',
      },
      // Shown live, but never a claim: a turn that missed its end must not hold the session.
      { runtimeOwned: true, executionId: context.handedOffTurnKey },
    )

    registerAgentRun(run)
    const state = createPreviewRunState({
      run,
      userId: context.conversationOwnerUserId,
      sessionId: context.conversationId,
    })
    const tools = createPreviewToolLog()
    const calls = callsById(context.provider, tools.states)
    const journal = journalTurnTools(
      {
        userId: context.userId,
        teamId: context.teamId,
        conversationId: context.conversationId,
        requestId: context.handedOffTurnKey ?? requestId,
        streamId,
        modelId: '',
      },
      tools.list,
    )
    const proof = observeRunProof()
    const repeats = createTurnRepeatGuard(state.emit)
    const plan = createPreviewPlanDisplay(state.emit, tools)
    const nativeReads = watchNativeReads(
      {
        sessionId: context.conversationId,
        userId: context.userId,
        conversationOwnerUserId: context.conversationOwnerUserId,
      },
      (update) => handlePreviewToolUpdate(state.emit, tools, update),
    )

    state.consumeFrames((frame) => consumePreviewToolPresentation(state.emit, tools, frame))

    state.emit({ type: 'atlas-autonomous-turn-start', messageId })
    state.emit({ type: 'phase', phase: 'thinking' })

    return {
      emit: state.emit,
      finish: () => {
        repeats.clear()
        void journal.end()
        state.finish()
        // What it posted in channels this turn wakes their other agents now, once.
        void wakeAfterTurn(context.conversationId).catch((err: unknown) => {
          logError('agent.channel.wake_after_turn_failed', err, {
            session_id: context.conversationId,
          })
        })
      },
      handleTool: (toolUpdate) => {
        calls.tool(toolUpdate)
        repeats.tool(toolUpdate)
        proof.tool(toolUpdate)
        handlePreviewToolUpdate(state.emit, tools, toolUpdate)
        nativeReads.tool(toolUpdate)
        journal.tool(toolUpdate)
        plan.observe(toolUpdate)
      },
      showPlan: plan.show,
      toolSteps: tools.list,
      proof: proof.parts,
      knownTool: (toolCallId) => tools.states.get(toolCallId),
      asked: calls.asked,
    }
  },
})

registerBackgroundToolPersistence()

const shown = withoutCompactionReplies(autonomous)

setClaudeCodeAutonomousUpdateHandler(withLostTurns(shown.update))
setClaudeCodeAutonomousPermissionHandler(shown.permission)
