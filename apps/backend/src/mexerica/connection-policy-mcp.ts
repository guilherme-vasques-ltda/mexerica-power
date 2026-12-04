import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { enforceConfiguredConnectionPolicy } from './connection-policy-store'

import type { AgentRef } from '@/lib/agents/identity'

/**
 * A JSON-RPC body as the proxy reads it, with the bytes it forwards once a policy
 * applies: re-encoded from what was checked, so a remote parser cannot read a
 * duplicated field differently. Null when the body cannot be read.
 */
export function readMcpBody(body: Uint8Array): { callsTool: boolean; checked: Uint8Array } | null {
  let parsed: unknown

  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    return null
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed]

  if (!messages.every((message) => typeof message === 'object' && message !== null)) return null

  return {
    callsTool: messages.some(
      (message) => (message as { method?: unknown }).method === 'tools/call',
    ),
    checked: new TextEncoder().encode(JSON.stringify(parsed)),
  }
}

/**
 * A request to a team MCP server, under the bot's choice for that server once its
 * administrator made one: tool calls are checked, a batch is one decision with
 * nothing sent when it is refused, and only the checked bytes go out. Listing the
 * server's tools stays as it was. Returns the body to forward.
 */
export async function enforceMcpConnectionPolicy(
  teamId: string,
  agent: AgentRef,
  serverId: string,
  body: Uint8Array | undefined,
): Promise<Uint8Array | undefined> {
  if (!body) return body
  const read = readMcpBody(body)
  const source = await credentialSourceOf(agent.sessionId)
  const configured = await enforceConfiguredConnectionPolicy(
    { teamId, botId: source?.sessionId ?? agent.sessionId, connection: `mcp:${serverId}` },
    read?.callsTool === false ? null : { effects: null, verified: read !== null },
  )

  return configured && read ? read.checked : body
}
