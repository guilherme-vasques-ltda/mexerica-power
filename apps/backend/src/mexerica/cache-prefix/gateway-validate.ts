const MAX_MESSAGES = 8_192
const MAX_CALLS = 2_048
const ALLOWED_ROLES = new Set(['system', 'developer', 'user', 'assistant', 'tool'])

export type JsonRecord = Readonly<Record<string, unknown>>

export const isObject = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const isUnknownArray = (value: unknown): value is readonly unknown[] => Array.isArray(value)

const nonemptyText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function hasValidTextContent(content: unknown): boolean {
  if (content === undefined || content === null || typeof content === 'string') return true
  if (!isUnknownArray(content)) return false

  return content.every(
    (part) => isObject(part) && part.type === 'text' && typeof part.text === 'string',
  )
}

function collectPendingCalls(
  calls: readonly unknown[],
  seenIds: Set<string>,
): Map<string, string> | undefined {
  const pending = new Map<string, string>()

  for (const call of calls) {
    if (!isObject(call) || call.type !== 'function' || 'custom' in call) return undefined
    const { id, function: fn } = call

    if (!nonemptyText(id) || seenIds.has(id) || !isObject(fn)) return undefined
    if (!nonemptyText(fn.name) || typeof fn.arguments !== 'string') return undefined
    seenIds.add(id)
    pending.set(id, fn.name)
  }

  return pending
}

function verifyToolResults(
  messages: readonly unknown[],
  start: number,
  pending: Map<string, string>,
): number | undefined {
  const count = pending.size

  for (let offset = 0; offset < count; offset++) {
    const message = messages[start + offset]

    if (!isObject(message) || message.role !== 'tool' || 'audio' in message) return undefined
    if ('tool_calls' in message || 'function_call' in message) return undefined
    if (!hasValidTextContent(message.content)) return undefined
    const id = message.tool_call_id

    if (!nonemptyText(id)) return undefined
    const name = pending.get(id)

    if (name === undefined || ('name' in message && message.name !== name)) return undefined
    pending.delete(id)
  }

  return count
}

function isValidMessageHeader(msg: unknown): msg is JsonRecord {
  if (!isObject(msg) || typeof msg.role !== 'string' || !ALLOWED_ROLES.has(msg.role)) {
    return false
  }
  if ('audio' in msg || 'function_call' in msg || 'tool_call_id' in msg) {
    return false
  }

  return hasValidTextContent(msg.content) && msg.role !== 'tool'
}

/** Validates Chat Completions messages, text-only leaves, and contiguous tool steps. */
export function validateGatewayMessages(
  messages: readonly unknown[],
): 'ok' | 'ambiguous_history' | 'analysis_limit' {
  if (messages.length > MAX_MESSAGES) return 'analysis_limit'
  const seenIds = new Set<string>()

  for (let index = 0; index < messages.length; index++) {
    const msg = messages[index]

    if (!isValidMessageHeader(msg)) return 'ambiguous_history'
    if (msg.tool_calls === undefined) continue
    const calls = msg.tool_calls

    if (msg.role !== 'assistant' || !isUnknownArray(calls) || calls.length === 0) {
      return 'ambiguous_history'
    }
    if (seenIds.size + calls.length > MAX_CALLS) return 'analysis_limit'
    const pending = collectPendingCalls(calls, seenIds)
    const stepCount = pending ? verifyToolResults(messages, index + 1, pending) : undefined

    if (stepCount === undefined) return 'ambiguous_history'
    index += stepCount
  }

  return 'ok'
}
