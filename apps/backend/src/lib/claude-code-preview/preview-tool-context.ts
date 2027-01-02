// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Shared contract between the Claude Code preview's MCP tool surfaces and the
// chat seam. Tool handlers run on the backend (any replica) while the turn's
// run lives on the replica serving the SSE stream; frames reach it through
// the run-frame bridge.
import { toolError } from '@/lib/mcp/protocol-rpc'
import { outsideLookupLimit } from '@/mexerica/lookup-limit'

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
  /** Immutable turn key bound to the caller's verified MCP token (`tky`). */
  callerTurnKey?: string
  ownerRequestId?: string
  bergaRole?: 'leader' | 'specialist'
  skybergaChat?: true
  /** Who started the active turn: a live user, or a trigger/automation/alert. */
  turnOrigin?: AgentSessionOrigin
  packageRoutine?: true
  /** A routine the package brought that runs as an ordinary turn. */
  packageTurn?: true
  routineCatalog?: ToolHandler
  /** Immutable turn origin bound to the caller's verified MCP token (`tor`). */
  callerTurnOrigin?: AgentSessionOrigin
  /** Mexerica (MEP-716): the active turn is a person's own, not a delegation or automation. */
  turnHuman?: boolean
  lookupLimit?: string
  /** Set from the verified Bot conversation, never from tool arguments. */
  browserBotId?: string
  botTopicAnswerOnly?: true
  locale: string
  /** The agent the conversation runs on (`antigravity`, `codex`, …), when pinned. */
  agentRuntime?: string
  /** The server-stored binding; never a tool argument. */
  runtimeId?: string
  /** Whether the client driving this turn can run tools on the user's machine. */
  localTools?: boolean
  /** Whether that client draws the secure input card, as the phone apps do without local tools. */
  secretCard?: boolean
  /** Whether that client shows what was done without asking, with its undo (MEP-1707). */
  actionUndo?: boolean
  /** Whether that undo covers an edit in My tasks (MEP-1983). */
  taskUndo?: boolean
  /** Chart types that client can render. */
  chartTypes?: string[]
  /** Chat UI blocks that client draws, as catalog ids. */
  uiCatalog?: string[]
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
      const limit = ctx.lookupLimit

      merged[name] = limit
        ? async (args) =>
            outsideLookupLimit(limit, name, args.scope)
              ? toolError(
                  limit === 'supplied'
                    ? 'Outside the requested sources. Stop using tools. Use only the supplied material. If missing, ask the user to provide it. No file was inspected by this tool.'
                    : 'Outside the requested sources. Stop. Answer only from allowed information.',
                )
              : handler(args)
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
  executionId?: string,
) => Promise<void>
