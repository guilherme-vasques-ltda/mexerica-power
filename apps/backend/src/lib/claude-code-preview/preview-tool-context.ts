// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Shared contract between the Claude Code preview's MCP tool surfaces and the
// chat seam. Tool handlers run on the backend (any replica) while the turn's
// run lives on the replica serving the SSE stream; frames reach it through
// the run-frame bridge.
import { agentConversations } from '@/lib/agent/db/shared'
import { toolError } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'
import { approvedReadTool } from '@/mexerica/trigger-read-only'

import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { ToolHandler } from '@/lib/mcp/protocol'

export type PreviewToolContext = {
  blockCodingPlugins?: boolean
  userId: string
  /** Durable run owner; supplies the conversation's execution mode and selected devices. */
  conversationOwnerUserId?: string
  teamId: string
  /** The conversation id (== agent session id). */
  sessionId: string
  /** Active chat request id, read from the durable conversation context. */
  turnKey?: string
  turnReadOnly?: boolean
  ownerRequestId?: string
  bergaRole?: 'leader' | 'specialist'
  /** Who started the active turn: a live user, or a trigger/automation/alert. */
  turnOrigin?: AgentSessionOrigin
  /** Mexerica (MEP-716): the active turn is a person's own, not a delegation or automation. */
  turnHuman?: boolean
  locale: string
  /** The agent the conversation runs on (`antigravity`, `codex`, …), when pinned. */
  agentRuntime?: string
  /** Whether the client driving this turn can run tools on the user's machine. */
  localTools?: boolean
  /** Whether that client draws the secure input card, as the phone apps do without local tools. */
  secretCard?: boolean
  /** Architecture diagram the desktop tab has open, when any. */
  diagramId?: string
  /** Slack thread the conversation is bound to, when any. */
  slackThread?: { teamId: string; channelId: string; threadTs: string }
}

/** One MCP tool: its advertised definition plus a context-bound handler. */
export type PreviewToolModule = {
  definitions: readonly unknown[]
  handlers: (ctx: PreviewToolContext) => Record<string, ToolHandler>
}

/** Every module's handlers by tool name. Two modules may not claim the same name. */
export function mergeToolHandlers(
  modules: readonly PreviewToolModule[],
  ctx: PreviewToolContext,
): Record<string, ToolHandler> {
  const merged: Record<string, ToolHandler> = {}

  for (const module of modules) {
    for (const [name, handler] of Object.entries(module.handlers(ctx))) {
      if (name in merged) throw new Error(`Duplicate preview tool name: ${name}`)
      merged[name] = ctx.turnReadOnly
        ? async (input) => {
            const current =
              ctx.turnKey &&
              approvedReadTool(name) &&
              (await agentConversations().findOne(
                {
                  sessionId: ctx.sessionId,
                  teamId: ctx.teamId,
                  userId: ctx.conversationOwnerUserId ?? ctx.userId,
                  'claudeCodePreviewContext.activeTurnKey': ctx.turnKey,
                  'claudeCodePreviewContext.activeTurnReadOnly': true,
                  archivedAt: { $exists: false },
                },
                { projection: { _id: 1 } },
              ))

            if (current) return handler(input)
            logEvent('info', 'agent.trigger.read_only_denied', {
              session_id: ctx.sessionId,
              reason: 'tool_invocation',
            })

            return toolError('This tool is unavailable in the read-only trigger turn.')
          }
        : handler
    }
  }

  return merged
}

/**
 * Publish an SSE frame (same vocabulary the desktop renders for the classic
 * agent: tool-input-available, tool-output-available, data-* cards, …) into
 * the conversation's active run, wherever that run is hosted.
 */
export type PublishPreviewFrame = (
  ctx: Pick<PreviewToolContext, 'userId' | 'sessionId' | 'conversationOwnerUserId'>,
  frame: Record<string, unknown>,
) => Promise<void>
