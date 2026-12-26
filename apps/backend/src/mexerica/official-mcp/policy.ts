import { readUniqueMcpMessages } from '../connection-policy-mcp'

import { studioRead } from './titanos-studio'

import type { OfficialMcpProvider } from './providers'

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
      /** A call among them creates or changes data. */
      writes?: true
      studio?: NonNullable<ReturnType<typeof studioRead>> & { id: unknown }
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

  const needed = provider.neededArgument?.[params.name]

  if (needed) {
    const value = isObject(params.arguments) ? params.arguments[needed] : undefined

    if (typeof value !== 'string' || !value.trim()) return false
  }

  return provider.readTools.has(params.name)
}

/** Whether one tool call is among those this provider's Bots may change data with. */
const writeCall = (provider: OfficialMcpProvider, params: unknown) =>
  isObject(params) &&
  typeof params.name === 'string' &&
  provider.writeTools?.has(params.name) === true

/**
 * Checks a JSON-RPC body before it reaches the provider: negotiating, listing and classified calls
 * pass; any other method, an unclassified tool, or an unreadable body is refused whole (a batch is
 * one decision, so nothing of it is sent).
 */
export function checkBody(
  provider: OfficialMcpProvider,
  body: Uint8Array,
  studioScopes: readonly string[] = [],
  grantedScopes: readonly string[] = [],
): BodyCheck {
  const parsed = readUniqueMcpMessages(body)

  if (!parsed || (provider.pilot && parsed.batch)) return { allowed: false, id: null }
  let calls = 0
  let writes = false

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
    if (method === 'tools/call') {
      if (provider.pilot) {
        const params = message.params

        if (!isObject(params) || typeof params.name !== 'string') return { allowed: false, id }
        const args = params.arguments === undefined ? {} : params.arguments

        if (
          !isObject(args) ||
          !provider.pilot.granted(params.name, grantedScopes) ||
          provider.pilot.accepts?.(params.name, args) === false
        )
          return { allowed: false, id }
      }
      const write = writeCall(provider, message.params)

      if (write || readCall(provider, message.params)) {
        writes ||= write
        calls += 1
        continue
      }
    }

    return { allowed: false, id: parsed.batch ? null : id }
  }

  return { allowed: true, calls, ...(writes ? { writes } : {}) }
}
