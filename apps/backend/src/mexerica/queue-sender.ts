import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { McpCallContext } from '@/mexerica/mcp-context'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const TAKEABLE = new Set(['app', 'app.computer_wait', 'mcp'])

/** Undefined is a person. A run has no stable sender token on queued messages. */
export function queueToken({
  agentRun,
  cliToken,
}: Pick<McpCallContext, 'agentRun' | 'cliToken'>): string | null | undefined {
  if (agentRun) return null
  if (cliToken?.principal.kind === 'agent') return cliToken.principal.id || null

  return undefined
}

/** The same answer for a request to the app's own routes. */
export function requestQueueToken(c: Context<{ Variables: AuthVariables }>) {
  const principal = c.get('cliToken')

  return queueToken({
    agentRun: c.get('agentRun') ? true : undefined,
    cliToken: principal && { principal },
  })
}

export function sentBy(
  message: PendingUserMessage,
  owner: string,
  userId: string,
  token?: string | null,
) {
  if (!TAKEABLE.has(message.source) || (message.actorUserId ?? owner) !== userId) return false
  if (token === undefined) return true

  return token !== null && message.source === 'mcp' && message.metadata?.cliTokenId === token
}
