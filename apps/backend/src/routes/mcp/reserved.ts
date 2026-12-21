import { toolError } from '@/lib/mcp/protocol'
import { idCandidates, mayReachAll } from '@/mexerica/reserved-bots/targets'

import { actsForPerson } from './bot-scope'

import type { McpCallContext } from './types'
import type { ToolHandler } from '@/lib/mcp/protocol'

/**
 * Who is reading over MCP: null for a person; for an agent, the Bot its token is bound to, or ''
 * when the token does not say, which reaches nothing inside a reserved boundary.
 */
export function mcpObserver(ctx: McpCallContext): string | null {
  const bot = ctx.cliToken?.principal.botSessionId

  if (bot) return bot

  return actsForPerson(ctx) ? '' : null
}

/** MCP tools that take a session id, under whatever argument name, answer "not found" for one inside a boundary the caller is not in. */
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
        if (!(await mayReachAll(observer, idCandidates({ args }))))
          return toolError('Session not found')

        return handler(args)
      },
    ]),
  )
}
