// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import type { Readable } from 'node:stream'

const SSE_BOUNDARY = /\r\n\r\n|\r\n\n|\n\r\n|\n\n|\r\r/u
const EVENT_LIMIT = 4 * 1024 * 1024
const JSON_LIMIT = 32 * 1024 * 1024

function leaksKey(text: string, key: string): boolean {
  const forms = [
    key,
    JSON.stringify(key).slice(1, -1),
    Array.from(key, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
    Buffer.from(key).toString('base64'),
    encodeURIComponent(key),
    Array.from(key, (char) => `%${char.charCodeAt(0).toString(16)}`).join(''),
  ]

  return forms.some((form) => text.includes(form))
}

/** The provider's own reason for a refusal, short and free of the key, for the log only. */
export async function providerReason(upstream: Response, key: string): Promise<string> {
  try {
    const text = (await upstream.text()).slice(0, 4096)
    const parsed: unknown = JSON.parse(text)
    const error = (parsed as { error?: unknown })?.error
    const message = typeof error === 'string' ? error : (error as { message?: unknown })?.message

    if (typeof message !== 'string' || leaksKey(text, key) || leaksKey(message, key)) return ''

    return message.replace(/\s+/gu, ' ').slice(0, 200)
  } catch {
    return ''
  }
}

export function containsProviderKey(text: string, key: string) {
  const secret = Buffer.from(key)
  const base64 = secret.toString('base64').replace(/={1,2}$/u, '')
  const base64url = secret.toString('base64url')

  for (let depth = 0; depth < 3; depth++) {
    if (text.includes(key) || text.includes(base64) || text.includes(base64url)) return true
    for (const [candidate] of text.matchAll(/[A-Za-z0-9+/_-]{4,}={0,2}/gu)) {
      if (
        candidate.length >= Math.ceil((secret.length * 4) / 3) &&
        Buffer.from(candidate, 'base64').includes(secret)
      )
        return true
    }
    const decoded = text
      .replace(/(?:%[\da-f]{2})+/giu, (part) => {
        try {
          return decodeURIComponent(part)
        } catch {
          return part
        }
      })
      .replace(/\\u([\da-f]{4})/giu, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      )
      .replaceAll('\\/', '/')

    if (decoded === text) break
    text = decoded
  }

  return false
}

function validateJson(text: string, key: string) {
  if (containsProviderKey(text, key)) throw new Error('Unexpected provider response.')
  const parsed: unknown = JSON.parse(text)
  const pending: unknown[] = [parsed]

  while (pending.length > 0) {
    const value = pending.pop()

    if (typeof value === 'string' && containsProviderKey(value, key))
      throw new Error('Unexpected provider response.')
    if (Array.isArray(value)) {
      for (const item of value) pending.push(item)
    } else if (value && typeof value === 'object') {
      for (const [name, child] of Object.entries(value)) pending.push(name, child)
    }
  }

  return parsed
}

type Fragment = { slot: string; value: string }

const responsesDeltas = new Set([
  'response.output_text.delta',
  'response.refusal.delta',
  'response.reasoning_summary_text.delta',
  'response.reasoning_text.delta',
  'response.function_call_arguments.delta',
])

function* streamFragments(data: unknown): Generator<Fragment> {
  if (!data || typeof data !== 'object') return
  const { choices, index, delta, type, content_block, output_index } = data as {
    choices?: { index?: number; delta?: Record<string, unknown> }[]
    index?: number
    delta?: Record<string, unknown> | string
    type?: string
    content_block?: Record<string, unknown>
    output_index?: number
  }

  if (typeof delta === 'string') {
    if (type && responsesDeltas.has(type)) {
      yield { slot: `responses:${output_index}:${type}`, value: delta }
      if (type === 'response.output_text.delta' || type === 'response.refusal.delta')
        yield { slot: 'responses:visible:text', value: delta }
    }

    return
  }
  const block =
    type === 'content_block_delta'
      ? delta
      : type === 'content_block_start'
        ? content_block
        : undefined

  if (block) {
    for (const [field, value] of Object.entries(block)) {
      if (field !== 'type' && typeof value === 'string')
        yield { slot: `block:${index}:${field}`, value }
      if ((field === 'text' || field === 'thinking') && typeof value === 'string')
        yield { slot: `anthropic:with-opening:${field}`, value }
    }
  }
  if (type === 'content_block_delta' && delta) {
    if (delta.type === 'text_delta' && typeof delta.text === 'string')
      yield { slot: 'anthropic:visible:text', value: delta.text }
    if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string')
      yield { slot: 'anthropic:visible:thinking', value: delta.thinking }
  }
  for (const [position, choice] of (Array.isArray(choices) ? choices : []).entries()) {
    if (!choice?.delta) continue
    for (const [field, value] of Object.entries(choice.delta)) {
      if (field !== 'role' && typeof value === 'string') {
        yield { slot: `choice:${choice.index}:${field}`, value }
        if (position === 0) yield { slot: `first-choice:${field}`, value }
      }
    }
    const { tool_calls, function_call } = choice.delta

    if (position === 0) {
      const { reasoning, reasoning_content } = choice.delta

      if (
        typeof reasoning === 'string' &&
        typeof reasoning_content === 'string' &&
        reasoning !== reasoning_content
      )
        throw new Error('Unexpected provider response.')
      const thought = reasoning_content ?? reasoning

      if (typeof thought === 'string') yield { slot: 'first-choice:thought', value: thought }
    }
    if (function_call && typeof function_call === 'object') {
      for (const [field, value] of Object.entries(function_call)) {
        if (typeof value === 'string') {
          yield { slot: `function:${choice.index}:${field}`, value }
          if (position === 0) yield { slot: `first-function:${field}`, value }
        }
      }
    }

    for (const tool of Array.isArray(tool_calls)
      ? (tool_calls as {
          index?: number
          function?: Record<string, unknown>
        }[])
      : []) {
      for (const [field, value] of Object.entries(tool?.function ?? {})) {
        if (typeof value === 'string') {
          yield { slot: `tool:${choice.index}:${tool.index}:${field}`, value }
          if (position === 0) yield { slot: `first-tool:${tool.index}:${field}`, value }
        }
      }
    }
  }
}

function validateEvent(event: string, key: string, tails: Map<string, string>) {
  if (containsProviderKey(event, key)) throw new Error('Unexpected provider response.')
  const data = event
    .split(/\r\n|\r|\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')

  if (!data || data.trim() === '[DONE]') return
  const parsed = validateJson(data, key)

  for (const { slot, value } of streamFragments(parsed)) {
    if (!tails.has(slot) && tails.size >= 256) throw new Error('Unexpected provider response.')
    const joined = (tails.get(slot) ?? '') + value

    if (containsProviderKey(joined, key)) throw new Error('Unexpected provider response.')
    tails.set(slot, joined.slice(-24 * key.length - 32))
  }

  return parsed
}

export async function* checkedProviderResponse(
  source: Readable,
  type: string,
  key: string,
  observe?: (validated: unknown) => void,
) {
  const streaming = type === 'text/event-stream'
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const tails = new Map<string, string>()
  let pending = ''

  for await (const chunk of source as AsyncIterable<Uint8Array>) {
    pending += decoder.decode(chunk, { stream: true })
    let match = streaming ? SSE_BOUNDARY.exec(pending) : null

    while (match) {
      const end = match.index + match[0].length

      if (end > EVENT_LIMIT) throw new Error('Unexpected provider response.')
      const event = pending.slice(0, end)

      const parsed = validateEvent(event, key, tails)

      observe?.(parsed)
      yield event
      pending = pending.slice(end)
      match = SSE_BOUNDARY.exec(pending)
    }
    if (pending.length > (streaming ? EVENT_LIMIT : JSON_LIMIT))
      throw new Error('Unexpected provider response.')
  }
  pending += decoder.decode()
  if (streaming && !pending) return
  const parsed = streaming ? validateEvent(pending, key, tails) : validateJson(pending, key)

  observe?.(parsed)
  yield pending
}
