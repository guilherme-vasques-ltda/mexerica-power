import { readUniqueMcpMessages } from '../connection-policy-mcp'

import { studioRead } from './titanos-studio'
import { boardsRead } from './trello-boards'

import type { OfficialMcpProvider } from './providers'
import type { BoardsRead } from './trello-boards'

const REQUESTS = new Set(['initialize', 'ping', 'tools/list'])
const NOTIFICATIONS = new Set([
  'notifications/initialized',
  'notifications/cancelled',
  'notifications/progress',
  'notifications/roots/list_changed',
])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export type BodyCheck =
  | {
      allowed: true
      calls: number
      studio?: NonNullable<ReturnType<typeof studioRead>> & { id: unknown }
      boards?: BoardsRead
    }
  | { allowed: false; id: unknown }

/** Whether one tool call stays inside what is classified as reading for this provider. */
export function readCall(provider: OfficialMcpProvider, params: unknown): boolean {
  if (!isObject(params) || typeof params.name !== 'string') return false
  const dispatch = provider.dispatchTool

  if (dispatch && params.name === dispatch.name) {
    const args = params.arguments

    return (
      isObject(args) &&
      typeof args[dispatch.argument] === 'string' &&
      dispatch.local.has(args[dispatch.argument] as string)
    )
  }

  return provider.readTools.has(params.name)
}

/**
 * Checks a JSON-RPC body before it reaches the provider: negotiating, listing and classified read
 * calls pass; any other method, an unclassified or writing tool, or an unreadable body is refused
 * whole (a batch is one decision, so nothing of it is sent).
 */
export function checkBody(
  provider: OfficialMcpProvider,
  body: Uint8Array,
  studioScopes: readonly string[] = [],
): BodyCheck {
  const parsed = readUniqueMcpMessages(body)

  if (!parsed) return { allowed: false, id: null }
  let calls = 0

  for (const message of parsed.messages) {
    if (!isObject(message) || message.jsonrpc !== '2.0') return { allowed: false, id: null }
    const id = message.id

    if (!('method' in message)) {
      if (!('result' in message) && !('error' in message)) return { allowed: false, id }
      continue
    }
    const method = message.method

    if (typeof method !== 'string') return { allowed: false, id }
    if (!('id' in message)) {
      if (!NOTIFICATIONS.has(method)) return { allowed: false, id: null }
      continue
    }
    if (REQUESTS.has(method)) continue
    if (
      method === 'tools/call' &&
      provider.id === 'titanos' &&
      !parsed.batch &&
      studioScopes.length
    ) {
      const studio = studioRead(message.params, studioScopes)

      if (studio) return { allowed: true, calls: 1, studio: { ...studio, id } }
    }
    if (method === 'tools/call' && readCall(provider, message.params)) {
      if (provider.id === 'trello') {
        const boards = parsed.batch ? null : boardsRead(id, message.params)

        return boards ? { allowed: true, calls: 1, boards } : { allowed: false, id: null }
      }
      calls += 1
      continue
    }

    return { allowed: false, id: parsed.batch ? null : id }
  }

  return { allowed: true, calls }
}

/** The JSON-RPC answer to a request the policy does not allow. */
export const refused = (id: unknown) =>
  Response.json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code: -32001,
      message:
        'Mexerica blocked this request: only functions classified as read-only run on this connection.',
    },
  })
