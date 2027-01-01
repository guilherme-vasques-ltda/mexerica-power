// The same check for a call to a connected MCP service.
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { heldAgain, waitingDestinations, waitingText } from './guard'

import type { AgentRef } from '@/lib/agents/identity'

type Call = { params?: { name?: unknown; arguments?: unknown } } | null

function callOf(body: Uint8Array | undefined) {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return undefined
  const params = (parsed.messages[0] as Call)?.params

  return typeof params?.name === 'string'
    ? { name: params.name, args: (params.arguments ?? {}) as Record<string, unknown> }
    : undefined
}

/** What the Agent is told instead of running the call, or undefined when it may run. */
export async function mcpDestinations(
  body: Uint8Array | undefined,
  { sessionId, userId }: AgentRef,
  teamId: string,
  service?: string,
): Promise<string | undefined> {
  const call = callOf(body)

  if (!call) return undefined
  const waiting = await waitingDestinations({ sessionId, userId, teamId }, call.name, call.args)

  return waiting.length > 0
    ? waitingText(waiting)
    : heldAgain({ sessionId, userId }, call.name, call.args, service)
}

/** What the Agent is told when a step asked again would do this call twice. */
export async function mcpHeldAgain(
  body: Uint8Array,
  who: { sessionId: string; userId: string },
  service?: string,
): Promise<string | undefined> {
  const call = callOf(body)

  return call && heldAgain(who, call.name, call.args, service)
}
