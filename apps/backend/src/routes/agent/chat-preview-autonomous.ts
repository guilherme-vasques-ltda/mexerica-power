// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Turns emitted by Claude Code itself after session/prompt has returned (for
// example a ScheduleWakeup firing) still belong to the attached conversation.
// Give them the same resumable run stream and durable assistant transcript as
// an interactive preview turn, without inventing a synthetic user message.
import { randomUUID } from 'node:crypto'

import * as agentDb from '@/lib/agent/db'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { runtimeTurnEnded } from '@/lib/agent/session-released'
import {
  createPreviewAssistantPartAccumulator,
  interruptToolSteps,
  turnInterruptedPart,
} from '@/lib/claude-code-preview/preview-transcript'
import { logError } from '@/lib/observability'
import { savingOutput } from '@/mexerica/calm-shutdown/saving-output'
import { clearOrReleaseHandoffTurn } from '@/mexerica/handoff-turn-fence'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { autonomousReplyParts } from '@/mexerica/run-proof/autonomous'
import { endVaultTurn } from '@/mexerica/vault-openings/turn'

import { settleHandedOnTurn } from './chat-preview-empty-reply'
import { CONNECTION_LOST_TOOL_ERROR } from './chat-preview-handoff'

import type {
  ClaudeCodeAutonomousContext,
  ClaudeCodeAutonomousPermission,
  ClaudeCodeAutonomousUpdate,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'
import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { PreviewToolStep } from '@/lib/claude-code-preview/preview-transcript'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'
import type { callsById } from '@/mexerica/dispatched-tool/repeated-id'
import type { RunProofParts } from '@/mexerica/run-proof/autonomous'

type AutonomousTurn = {
  messageId: string
  startedAt: number
  context: ClaudeCodeAutonomousContext
  emit: (frame: Record<string, unknown>) => void
  finish: () => void
  handleTool: (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) => void
  showPlan: (update: Extract<PreviewAgentUpdate, { kind: 'plan' }>) => string
  toolSteps: () => PreviewToolStep[]
  proof?: RunProofParts
  knownTool?: (toolCallId: string) => KnownTool | undefined
  asked?: ReturnType<typeof callsById>['asked']
  orderedParts: ReturnType<typeof createPreviewAssistantPartAccumulator>
}

type AutonomousTurnDeps = {
  begin: (
    context: ClaudeCodeAutonomousContext,
    messageId: string,
  ) => Omit<AutonomousTurn, 'messageId' | 'startedAt' | 'context' | 'orderedParts'>
  authorize?: typeof handleOpenAbPermissionRequest
}

function keyOf(context: ClaudeCodeAutonomousContext): string {
  return `${context.teamId}:${context.conversationId}`
}

function beginTurn(context: ClaudeCodeAutonomousContext, deps: AutonomousTurnDeps): AutonomousTurn {
  const messageId = randomUUID()

  return {
    ...deps.begin(context, messageId),
    messageId,
    startedAt: Date.now(),
    context: {
      teamId: context.teamId,
      conversationId: context.conversationId,
      userId: context.userId,
      conversationOwnerUserId: context.conversationOwnerUserId,
      locale: context.locale,
      ...(context.handedOffTurnKey ? { handedOffTurnKey: context.handedOffTurnKey } : {}),
      ...(context.handoffAdoptionId ? { handoffAdoptionId: context.handoffAdoptionId } : {}),
    },
    orderedParts: createPreviewAssistantPartAccumulator(),
  }
}

async function finishTurn(
  turn: AutonomousTurn,
  interrupted?: ReturnType<typeof turnInterruptedPart>,
  toolError?: string,
  outcome?: unknown,
): Promise<void> {
  // The transcript belongs to the conversation owner, not to whoever happened
  // to run the last interactive turn.
  const {
    conversationId,
    teamId,
    conversationOwnerUserId: userId,
    locale,
    handedOffTurnKey,
    handoffAdoptionId,
  } = turn.context
  const steps =
    interrupted || toolError ? interruptToolSteps(turn.toolSteps(), toolError) : turn.toolSteps()
  const said = turn.orderedParts.materialize(steps)
  const parts = autonomousReplyParts(said, { proof: turn.proof, interrupted, toolError })
  const empty = handedOffTurnKey ? await settleHandedOnTurn(turn, parts, outcome) : {}

  // Clear handedOffTurnKey / adoption lease BEFORE releasing the run and BEFORE awaiting transcript storage,
  // so no concurrent re-adoption can observe the completed handoff and call loadSession again.
  if (!toolError && (handedOffTurnKey || handoffAdoptionId)) {
    try {
      await trackAgentProducer(() =>
        clearOrReleaseHandoffTurn(
          conversationId,
          teamId,
          handedOffTurnKey,
          handoffAdoptionId,
          agentDb,
        ),
      )
    } catch (error) {
      logError('agent.chat.preview_handoff_clear.error', error, {
        session_id: conversationId,
        team_id: teamId,
      })
    }
  }

  if (!handedOffTurnKey) void trackAgentProducer(() => endVaultTurn(conversationId, null))
  // Runtime termination ends the stream and its lease immediately. Database
  // persistence must not keep an idle runtime displayed as Thinking. A queued message waits for it.
  turn.finish()
  const endedAt = Date.now()

  try {
    if (parts.length > 0) {
      const message = { id: turn.messageId, parts }
      const entry = { sessionId: conversationId, userId, teamId, message, locale }

      // Shutdown waits for this write: a closed tunnel ends the turn while storage is still open.
      await trackAgentProducer(() =>
        savingOutput(teamId, conversationId, () => agentDb.appendAutonomousConversationTurn(entry)),
      )
    }
    await empty.ask?.()
  } catch (error) {
    logError('agent.chat.preview_autonomous_persist.error', error, {
      session_id: conversationId,
      team_id: teamId,
    })
  } finally {
    void runtimeTurnEnded(userId, conversationId, { startedAt: turn.startedAt, endedAt })
  }
}

export function createClaudeCodeAutonomousUpdateHandler(deps: AutonomousTurnDeps) {
  const turns = new Map<string, AutonomousTurn>()
  const openTurn = (context: ClaudeCodeAutonomousContext): AutonomousTurn => {
    const key = keyOf(context)
    const existing = turns.get(key)

    if (existing) return existing
    const turn = beginTurn(context, deps)

    turns.set(key, turn)

    return turn
  }

  return {
    update: (update: ClaudeCodeAutonomousUpdate): void | Promise<void> => {
      if (update.update.kind === 'agent' && update.update.update.kind === 'runtime-state') return
      if (
        update.update.kind === 'async-task' ||
        update.update.kind === 'prompt-suggestion' ||
        update.update.kind === 'session-config'
      )
        return
      if (update.update.kind === 'status') {
        if (update.update.status === 'active') {
          // Snapshots are broadcast to all observers, including connections
          // that do not own the executing prompt. Only output or permission
          // delivery may open a transcript; activity alone is not a new turn.
          const turn = turns.get(keyOf(update))

          if (turn && update.update.runtimeSnapshot)
            turn.emit({ type: 'runtime-state', snapshot: update.update.runtimeSnapshot })
        }

        return
      }
      if (update.update.kind === 'complete' || update.update.kind === 'interrupted') {
        const key = keyOf(update)
        // A CLI that died between turns has no turn open; its notice is one.
        const turn =
          update.update.kind === 'interrupted' && update.update.message
            ? openTurn(update)
            : turns.get(key)

        if (!turn) {
          if (
            update.update.kind === 'complete' &&
            (update.handedOffTurnKey || update.handoffAdoptionId)
          ) {
            void trackAgentProducer(() =>
              clearOrReleaseHandoffTurn(
                update.conversationId,
                update.teamId,
                update.handedOffTurnKey,
                update.handoffAdoptionId,
                agentDb,
              ),
            ).catch((error: unknown) => {
              logError('agent.chat.preview_handoff_clear.error', error, {
                session_id: update.conversationId,
                team_id: update.teamId,
              })
            })
          }

          return
        }
        if (update.update.runtimeSnapshot)
          turn.emit({ type: 'runtime-state', snapshot: update.update.runtimeSnapshot })
        turns.delete(key)
        if (update.update.kind === 'complete') {
          void finishTurn(turn, undefined, undefined, update.update.runtimeSnapshot?.lastOutcome)

          return
        }
        // The transport dropped and reattaching gave up. The runtime may still
        // run the agent; the next prompt reattaches it.
        if (update.update.reason === 'runtime_connection_lost') {
          void finishTurn(turn, undefined, CONNECTION_LOST_TOOL_ERROR)

          return
        }
        // The turn produced whatever it produced and then its runtime vanished.
        // Say why, live and in the transcript, instead of the stream simply
        // stopping and leaving the conversation looking like it still waits.
        const part = turnInterruptedPart(`${turn.messageId}:interrupted`, {
          reason: 'error',
          message:
            update.update.message ??
            'The agent stopped before it finished. Send a message to continue.',
        })

        turn.emit(part)
        void finishTurn(turn, part)

        return
      }
      const turn = openTurn(update)

      if (update.update.kind === 'text') {
        if (turn.orderedParts.appendText(update.update.text, update.update)) {
          turn.emit({
            type: 'text-start',
            messageId: update.update.messageId,
            phase: update.update.phase,
          })
        }
        turn.emit({ type: 'text-delta', delta: update.update.text })
      } else if (update.update.update.kind === 'thought') {
        turn.orderedParts.appendReasoning(update.update.update.text)
        turn.emit({ type: 'reasoning-delta', delta: update.update.update.text })
      } else if (update.update.update.kind === 'plan') {
        turn.orderedParts.appendTool(turn.showPlan(update.update.update))
      } else if (update.update.update.kind === 'tool') {
        const toolUpdate = update.update.update

        turn.handleTool(toolUpdate)
        if (turn.toolSteps().some((step) => step.toolCallId === toolUpdate.toolCallId)) {
          turn.orderedParts.appendTool(toolUpdate.toolCallId)
        }
      }
    },
    // Governed tool calls in a runtime-started turn go through the very same
    // authorization path as an interactive turn: Full Access auto-allows, and
    // anything else raises an approval on this turn's own run stream. Waits and
    // grants are actor-scoped, the pending-message check that supersedes them
    // is owner-scoped, so both identities are passed.
    permission: (permission: ClaudeCodeAutonomousPermission): Promise<OpenAbPermissionOutcome> => {
      const turn = openTurn(permission)
      const { request, handedOffTurnKey, handoffAdoptionId, reattached } = permission
      const call = { request, knownTool: turn.knownTool?.(request.toolCall.toolCallId) }

      // Mexerica: after a plugin read, native and MCP calls ask the person here too (MEP-593).
      return (deps.authorize ?? permissionAfterPluginRead)({
        userId: permission.userId,
        conversationOwnerUserId: permission.conversationOwnerUserId,
        conversationId: permission.conversationId,
        ...(turn.asked?.(call) ?? call),
        emit: turn.emit,
        handleTool: turn.handleTool,
        handedOff: Boolean(handedOffTurnKey ?? handoffAdoptionId ?? reattached),
      })
    },
  }
}
