import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { enforceConfiguredConnectionPolicy } from './connection-policy-store'

import type { AgentRef } from '@/lib/agents/identity'

/** Whether any object in valid JSON text names one key twice, which parsers resolve differently. */
function hasDuplicateKeys(text: string): boolean {
  const scopes: (Set<string> | null)[] = []
  let expectKey = false

  let i = 0

  while (i < text.length) {
    const char = text[i]

    if (char === '"') {
      let end = i + 1

      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      const keys = scopes.at(-1)

      if (keys && expectKey) {
        const key = JSON.parse(text.slice(i, end + 1)) as string

        if (keys.has(key)) return true
        keys.add(key)
        expectKey = false
      }
      i = end
    } else if (char === '{') {
      scopes.push(new Set())
      expectKey = true
    } else if (char === '[') {
      scopes.push(null)
    } else if (char === '}' || char === ']') {
      scopes.pop()
    } else if (char === ',') {
      expectKey = scopes.at(-1) instanceof Set
    }
    i += 1
  }

  return false
}

/**
 * Whether a JSON-RPC body calls a tool. Null when it cannot be read, or when it
 * repeats a key, since the remote server might then read another method than the
 * proxy did; the bytes forwarded are always the ones read here.
 */
export function mcpBodyCallsTool(body: Uint8Array): boolean | null {
  let text: string
  let parsed: unknown

  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed]

  if (!messages.every((message) => typeof message === 'object' && message !== null)) return null
  if (hasDuplicateKeys(text)) return null

  return messages.some((message) => (message as { method?: unknown }).method === 'tools/call')
}

/**
 * A request to a team MCP server, under the bot's choice for that server once its
 * administrator made one: a tool call is checked, a batch is one decision with
 * nothing sent when it is refused, and an unreadable body counts as unverified.
 * Listing the server's tools stays as it was.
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
