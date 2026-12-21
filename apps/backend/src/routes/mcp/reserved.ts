import { toolError } from '@/lib/mcp/protocol'
import { actsForPerson } from './bot-scope'

import { observerMayReach } from '@/mexerica/reserved-bots/boundary'

import type { ToolHandler } from '@/lib/mcp/protocol'
import type { McpCallContext } from './types'

/**
 * Who is reading over MCP: null for a person; for an agent, the Bot its token is bound to, or ''
 * when the token does not say, which reaches nothing inside a reserved boundary.
 */
export function mcpObserver(ctx: McpCallContext): string | null {
  const bot = ctx.cliToken?.principal.botSessionId

  if (bot) return bot

  return actsForPerson(ctx) ? '' : null
}

const SESSION_ARGS = ['session_id', 'parent_session_id', 'thread_id', 'target_session_id']

/** MCP tools that take a session id answer "not found" for one inside a boundary the caller is not in. */
export function withoutReservedSessions(
  tools: Record<string, ToolHandler>,
  ctx: McpCallContext,
): Record<string, ToolHandler> {
  const observer = mcpObserver(ctx)

  if (observer === null) return tools

  return Object.fromEntries(
    Object.entries(tools).map(([name, handler]) => [
      name,
      async (args: Record<string, unknown>) => {
        for (const key of SESSION_ARGS) {
          const id = typeof args[key] === 'string' ? args[key].trim() : ''

          if (id && !(await observerMayReach(observer, id)))
            return toolError(`Session not found: ${id}`)
        }

        return handler(args)
      },
    ]),
  )
}
