// The same check for a call to a connected MCP service.
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { waitingDestinations, waitingText } from './guard'

import type { AgentRef } from '@/lib/agents/identity'

type Call = { params?: { name?: unknown; arguments?: unknown } } | null

/** What the Agent is told instead of running the call, or undefined when it may run. */
export async function mcpDestinations(
  body: Uint8Array | undefined,
  { sessionId, userId }: AgentRef,
  teamId: string,
): Promise<string | undefined> {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return undefined
  const params = (parsed.messages[0] as Call)?.params

  if (typeof params?.name !== 'string' || !params.arguments) return undefined
  const waiting = await waitingDestinations(
    { sessionId, userId, teamId },
    params.name,
    params.arguments as Record<string, unknown>,
  )

  return waiting.length > 0 ? waitingText(waiting) : undefined
}
