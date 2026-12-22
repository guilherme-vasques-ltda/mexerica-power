// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Turns emitted by Claude Code itself after session/prompt has returned (for
// example a ScheduleWakeup firing) still belong to the attached conversation.
// Give them the same resumable run stream and durable assistant transcript as
// an interactive preview turn, without inventing a synthetic user message.
import { randomUUID } from 'node:crypto'

import * as agentDb from '@/lib/agent/db'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { withoutEmptyTurnSentinel } from '@/lib/claude-code-preview/empty-turn'
import {
  createPreviewAssistantPartAccumulator,
  interruptToolSteps,
  turnInterruptedPart,
} from '@/lib/claude-code-preview/preview-transcript'
import { logError } from '@/lib/observability'
import { settleEmptyReply } from '@/mexerica/empty-reply/settle'
import { clearOrReleaseHandoffTurn } from '@/mexerica/handoff-turn-fence'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { endedWell } from '@/mexerica/trigger-good-run'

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
import type { UIMessage } from 'ai'

type AutonomousTurn = {
  messageId: string
  context: ClaudeCodeAutonomousContext
  emit: (frame: Record<string, unknown>) => void
  finish: () => void
  handleTool: (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) => void
  showPlan: (update: Extract<PreviewAgentUpdate, { kind: 'plan' }>) => string
  toolSteps: () => PreviewToolStep[]
  knownTool?: (toolCallId: string) => KnownTool | undefined
  text: string
  reasoning: string
  orderedParts: ReturnType<typeof createPreviewAssistantPartAccumulator>
}

type AutonomousTurnDeps = {
  begin: (
    context: ClaudeCodeAutonomousContext,
    messageId: string,
  ) => Omit<AutonomousTurn, 'messageId' | 'context' | 'text' | 'reasoning' | 'orderedParts'>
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
    context: {
      teamId: context.teamId,
      conversationId: context.conversationId,
      userId: context.userId,
      conversationOwnerUserId: context.conversationOwnerUserId,
      locale: context.locale,
      ...(context.handedOffTurnKey ? { handedOffTurnKey: context.handedOffTurnKey } : {}),
      ...(context.handoffAdoptionId ? { handoffAdoptionId: context.handoffAdoptionId } : {}),
    },
    text: '',
    reasoning: '',
    orderedParts: createPreviewAssistantPartAccumulator(),
  }
}

async function finishTurn(
  turn: AutonomousTurn,
  interrupted?: ReturnType<typeof turnInterruptedPart>,
  toolError?: string,
  ranToEnd = false,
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
  const parts = [
    ...withoutEmptyTurnSentinel(turn.orderedParts.materialize(steps)),
    ...(interrupted ? [interrupted as unknown as UIMessage['parts'][number]] : []),
  ]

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

  // Mexerica (MEP-1739): a person's turn that a restart handed on is settled where it ends.
  const empty =
    handedOffTurnKey && ranToEnd
      ? await settleEmptyReply(
          {
            sessionId: conversationId,
            ownerUserId: userId,
            actorUserId: turn.context.userId,
          },
          parts,
        )
      : {}

  if (empty.notice) {
    turn.emit(empty.notice)
    parts.push(empty.notice as unknown as UIMessage['parts'][number])
  }

  // Runtime termination ends the stream and its lease immediately. Database
  // persistence must not keep an idle runtime displayed as Thinking.
  turn.finish()
  try {
    if (parts.length > 0) {
      // Shutdown waits for this write: a closed tunnel ends the turn while storage is still open.
      await trackAgentProducer(() =>
        agentDb.appendAutonomousConversationTurn({
          sessionId: conversationId,
          userId,
          teamId,
          message: {
            id: turn.messageId,
            parts,
          },
          locale,
        }),
      )
    }
    await empty.ask?.()
  } catch (error) {
    logError('agent.chat.preview_autonomous_persist.error', error, {
      session_id: conversationId,
      team_id: teamId,
    })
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
          void finishTurn(
            turn,
            undefined,
            undefined,
            endedWell(update.update.runtimeSnapshot?.lastOutcome),
          )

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
        turn.text += update.update.text
        if (turn.orderedParts.appendText(update.update.text, update.update)) {
          turn.emit({
            type: 'text-start',
            messageId: update.update.messageId,
            phase: update.update.phase,
          })
        }
        turn.emit({ type: 'text-delta', delta: update.update.text })
      } else if (update.update.update.kind === 'thought') {
        turn.reasoning += update.update.update.text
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
    // anything else raises an approval on this turn's own run stream. Both
    // identities are passed for the same reason an interactive turn passes
    // them — waits and grants are actor-scoped, the pending-message check that
    // supersedes them is owner-scoped.
    permission: (permission: ClaudeCodeAutonomousPermission): Promise<OpenAbPermissionOutcome> => {
      const turn = openTurn(permission)

      // Mexerica: after a plugin read, native and MCP calls ask the person here too (MEP-593).
      return (deps.authorize ?? permissionAfterPluginRead)({
        userId: permission.userId,
        conversationOwnerUserId: permission.conversationOwnerUserId,
        conversationId: permission.conversationId,
        request: permission.request,
        knownTool: turn.knownTool?.(permission.request.toolCall.toolCallId),
        emit: turn.emit,
        handleTool: turn.handleTool,
      })
    },
  }
}
