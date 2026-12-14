import { getConversationBySessionId } from '@/lib/agent/db'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'
import type { McpCallContext } from '@/routes/mcp/types'

/** An agent's run token or an agent token, rather than the person or their personal token. */
export const isAgentMcpCaller = (ctx: Pick<McpCallContext, 'agentRun' | 'cliToken'>) =>
  ctx.agentRun === true ||
  (ctx.cliToken !== undefined && ctx.cliToken.principal.kind !== 'personal')

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const refused = (message: string) => Promise.resolve(toolError(message))

export const refuseSessionCredentials = () =>
  refused('Only the person chooses a session’s credentials, in the app.')

/** A session nuphos_ask would create: no id yet, or an id nobody has, and not a Task under a Bot. */
async function startsNewSession(args: Record<string, unknown>) {
  if (text(args.parent_session_id)) return false
  const sessionId = text(args.session_id)

  return !sessionId || !(await getConversationBySessionId(sessionId))
}

/** nuphos_check without the request ids: an agent caller cannot answer them. */
function withoutRequestIds(result: ToolResult): ToolResult {
  const payload = result.structuredContent as { requests?: Record<string, unknown>[] } | undefined

  if (result.isError || !Array.isArray(payload?.requests)) return result

  return toolResult({
    ...payload,
    requests: payload.requests.map(({ request_id: _omitted, ...request }) => request),
  })
}

/**
 * The person's own decisions stay with the person over MCP too, as `cliTokenDenied` keeps
 * them on the REST routes. An agent caller cannot answer a pending request (a tool approval,
 * a question or a credential ask), switch Full Access or pick a session's credentials, and a
 * session it starts never has more than the person's default: Full Access off.
 */
export function withPersonDecisions(
  tools: Record<string, ToolHandler>,
  ctx: Pick<McpCallContext, 'agentRun' | 'cliToken'>,
): Record<string, ToolHandler> {
  if (!isAgentMcpCaller(ctx)) return tools
  const {
    nuphos_ask: ask,
    nuphos_check: check,
    nuphos_update_session: update,
    nuphos_update_credentials: credentials,
  } = tools

  return {
    ...tools,
    ...(ask && {
      nuphos_ask: async (args) => {
        if (text(args.request_id))
          return refused('Only the person answers this request, in the app.')
        if (args.full_access === true)
          return refused('Only the person turns on Full Access, in the app.')

        return ask(
          args.full_access === undefined && (await startsNewSession(args))
            ? { ...args, full_access: false }
            : args,
        )
      },
    }),
    ...(check && { nuphos_check: async (args) => withoutRequestIds(await check(args)) }),
    ...(update && {
      nuphos_update_session: (args) =>
        args.full_access !== undefined
          ? refused('Only the person changes Full Access, in the app.')
          : update(args),
    }),
    ...(credentials && {
      nuphos_update_credentials: refuseSessionCredentials,
    }),
  }
}
