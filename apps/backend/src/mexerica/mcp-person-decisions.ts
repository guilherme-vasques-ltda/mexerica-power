import { toolError } from '@/lib/mcp/protocol'

import type { ToolHandler } from '@/lib/mcp/protocol'
import type { McpCallContext } from '@/routes/mcp/types'

/** An agent's run token or an agent token, rather than the person or their personal token. */
export const isAgentMcpCaller = (ctx: Pick<McpCallContext, 'agentRun' | 'cliToken'>) =>
  ctx.agentRun === true ||
  (ctx.cliToken !== undefined && ctx.cliToken.principal.kind !== 'personal')

/**
 * The person's own decisions stay with the person over MCP too: an agent caller cannot
 * answer a pending request (a tool approval, a question or a credential ask) or switch
 * a session's Full Access, as `cliTokenDenied` refuses the same on the REST routes.
 */
export function withPersonDecisions(
  tools: Record<string, ToolHandler>,
  ctx: Pick<McpCallContext, 'agentRun' | 'cliToken'>,
): Record<string, ToolHandler> {
  if (!isAgentMcpCaller(ctx)) return tools
  const ask = tools.nuphos_ask
  const update = tools.nuphos_update_session

  return {
    ...tools,
    ...(ask && {
      nuphos_ask: (args) =>
        typeof args.request_id === 'string' && args.request_id.trim()
          ? Promise.resolve(toolError('Only the person answers this request, in the app.'))
          : ask(args),
    }),
    ...(update && {
      nuphos_update_session: (args) =>
        args.full_access !== undefined
          ? Promise.resolve(toolError('Only the person changes Full Access, in the app.'))
          : update(args),
    }),
  }
}
