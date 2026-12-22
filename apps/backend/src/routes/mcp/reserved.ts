import { toolError } from '@/lib/mcp/protocol'
import { observerMayReach } from '@/mexerica/reserved-bots/boundary'
import { idCandidates, mayReachAll } from '@/mexerica/reserved-bots/targets'

import { actsForPerson } from './bot-scope'

import type { McpCallContext } from './types'
import type { ToolHandler } from '@/lib/mcp/protocol'

/**
 * Who is reading over MCP: null for a person; for an agent, the conversation its credential was made
 * for, or '' when it does not say, which reaches nothing inside a reserved boundary.
 */
export function mcpObserver(ctx: McpCallContext): string | null {
  const observer = ctx.observer ?? ctx.cliToken?.principal.botSessionId

  if (observer) return observer

  return actsForPerson(ctx) ? '' : null
}

/**
 * Whether the caller may reach every session a tool has resolved. A person passes; an agent reaches its
 * own side of a boundary, and one whose credential names no conversation nothing inside any.
 */
export async function mcpMayReach(
  ctx: McpCallContext,
  ...sessionIds: (string | null | undefined)[]
): Promise<boolean> {
  const observer = mcpObserver(ctx)

  if (observer === null) return true
  for (const sessionId of sessionIds)
    if (sessionId && !(await observerMayReach(observer, sessionId))) return false

  return true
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
