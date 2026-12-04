import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { enforceConfiguredConnectionPolicy } from './connection-policy-store'

import type { AgentRef } from '@/lib/agents/identity'

/** Whether a JSON-RPC body calls a tool; null when it cannot be read, so nothing in it is trusted. */
export function mcpBodyCallsTool(body: Uint8Array): boolean | null {
  let parsed: unknown

  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    return null
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed]

  if (!messages.every((message) => typeof message === 'object' && message !== null)) return null

  return messages.some((message) => (message as { method?: unknown }).method === 'tools/call')
}

/**
 * A tool call to a team MCP server, under the bot's choice for that server once
 * its administrator made one. A batch is one decision: nothing in it is sent when
 * it is refused. Listing and reading the server's tools stay as they were.
 */
export async function enforceMcpConnectionPolicy(
  teamId: string,
  agent: AgentRef,
  serverId: string,
  body: Uint8Array | undefined,
): Promise<void> {
  if (!body) return
  const callsTool = mcpBodyCallsTool(body)

  if (callsTool === false) return
  const source = await credentialSourceOf(agent.sessionId)

  await enforceConfiguredConnectionPolicy(
    { teamId, botId: source?.sessionId ?? agent.sessionId, connection: `mcp:${serverId}` },
    { effects: null, verified: callsTool === true },
  )
}
