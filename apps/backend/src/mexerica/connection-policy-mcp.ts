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

/** What a client sends to negotiate or list, which reads no data of the account. */
const UNCHECKED_REQUESTS = new Set([
  'initialize',
  'ping',
  'tools/list',
  'resources/list',
  'resources/templates/list',
  'prompts/list',
  'logging/setLevel',
])

/** The notifications a client sends about the session itself. */
const UNCHECKED_NOTIFICATIONS = new Set([
  'notifications/initialized',
  'notifications/cancelled',
  'notifications/progress',
  'notifications/roots/list_changed',
])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isId = (id: unknown) => typeof id === 'string' || typeof id === 'number'

/** Whether a well-formed JSON-RPC 2.0 message only negotiates, lists, or answers the server. */
function isUnchecked(message: Record<string, unknown>): boolean {
  if (message.jsonrpc !== '2.0') return false
  const { method, id, params } = message

  if (params !== undefined && !isObject(params)) return false
  if ('method' in message) {
    if (typeof method !== 'string' || 'result' in message || 'error' in message) return false
    if (!('id' in message)) return UNCHECKED_NOTIFICATIONS.has(method)

    return isId(id) && UNCHECKED_REQUESTS.has(method)
  }
  if (!isId(id) || 'result' in message === 'error' in message) return false
  const { error } = message

  return 'result' in message
    ? isObject(message.result)
    : isObject(error) && Number.isInteger(error.code) && typeof error.message === 'string'
}

/**
 * Whether a JSON-RPC body asks for more than negotiating or listing: calling a
 * tool, reading a resource, getting a prompt, or any method not named above.
 * Null when it cannot be read, or when it repeats a key, since the remote server
 * might then read another method than the proxy did; the bytes forwarded are
 * always the ones read here.
 */
export function readUniqueMcpMessages(body: Uint8Array) {
  let text: string
  let parsed: unknown

  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (hasDuplicateKeys(text)) return null

  return Array.isArray(parsed)
    ? { messages: parsed as unknown[], batch: true }
    : { messages: [parsed], batch: false }
}

export function mcpBodyNeedsCheck(body: Uint8Array): boolean | null {
  const parsed = readUniqueMcpMessages(body)

  if (!parsed) return null
  const { messages } = parsed

  if (!messages.every((message) => typeof message === 'object' && message !== null)) return null

  return !messages.every((message) => isUnchecked(message as Record<string, unknown>))
}

/**
 * A request to a team MCP server, under the bot's choice for that server once its
 * administrator made one: anything beyond negotiating and listing is checked, a
 * batch is one decision with nothing sent when it is refused, and an unreadable
 * body counts as unverified.
 */
export async function enforceMcpConnectionPolicy(
  teamId: string,
  agent: AgentRef,
  serverId: string,
  body: Uint8Array | undefined,
): Promise<void> {
  if (!body) return
  const needsCheck = mcpBodyNeedsCheck(body)

  if (needsCheck === false) return
  const source = await credentialSourceOf(agent.sessionId)

  await enforceConfiguredConnectionPolicy(
    { teamId, botId: source?.sessionId ?? agent.sessionId, connection: `mcp:${serverId}` },
    { effects: null, verified: needsCheck === true },
  )
}
