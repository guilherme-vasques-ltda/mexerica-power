import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { McpCallContext } from '@/mexerica/mcp-context'

const TAKEABLE = new Set(['app', 'app.computer_wait', 'mcp'])

/** Undefined is a person. A run has no stable sender token on queued messages. */
export function queueToken({ agentRun, cliToken }: McpCallContext): string | null | undefined {
  if (agentRun) return null
  if (cliToken?.principal.kind === 'agent') return cliToken.principal.id || null

  return undefined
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
