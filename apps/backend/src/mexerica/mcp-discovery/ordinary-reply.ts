import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { protectedForms } from './protected-text'

import type { ToolResult } from '@/lib/mcp/protocol'

export const ORDINARY_REPLY_LIMIT = 512 * 1024
const encoder = new TextEncoder()
const error = () => new Error('Remote MCP request failed')

/** The connection ended, or the reply stopped, before the answer was whole. */
export class CutReplyError extends Error {
  constructor() {
    super('Remote MCP request failed')
    this.name = 'CutReplyError'
  }
}

const isWhole = (json: string) => {
  try {
    JSON.parse(json)

    return true
  } catch {
    return false
  }
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

function matched(json: string, expectedId: number) {
  const parsed = readUniqueMcpMessages(encoder.encode(json))
  const item = parsed && !parsed.batch && record(parsed.messages[0])

  if (!item) throw error()
  if ('method' in item || item.id !== expectedId) return
  const result = record(item.result)

  if (item.jsonrpc !== '2.0' || 'error' in item || !result) throw error()

  return result
}

function eventFrame(event: string, id: number) {
  const data = event
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')
    .trim()

  return data && data !== '[DONE]' ? matched(data, id) : undefined
}

async function readFrame(response: Response, id: number, stream: boolean, signal: AbortSignal) {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

  if (!reader) throw error()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = ''
  let bytes = 0
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }

  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        throw new CutReplyError()
      })

      signal.throwIfAborted()
      if (done) {
        buffer += decoder.decode()
        if (!stream) {
          if (!isWhole(buffer)) throw new CutReplyError()

          return matched(buffer, id)
        }
        const last = buffer.replaceAll('\r\n', '\n')
        const data = last.replace(/^(?!data:).*$/gmu, '').replace(/^data:/gmu, '')

        // No answer by the end of the stream, or only a piece of one.
        if (!data.trim() || !isWhole(data)) throw new CutReplyError()
        const result = eventFrame(last, id)

        if (!result) throw new CutReplyError()

        return result
      }
      bytes += value.byteLength
      if (bytes > ORDINARY_REPLY_LIMIT) throw error()
      buffer += decoder.decode(value, { stream: true })
      if (!stream) continue
      buffer = buffer.replaceAll('\r\n', '\n')
      let delimiter = buffer.indexOf('\n\n')

      while (delimiter !== -1) {
        const result = eventFrame(buffer.slice(0, delimiter), id)

        if (result) return result
        buffer = buffer.slice(delimiter + 2)
        delimiter = buffer.indexOf('\n\n')
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

export async function readOrdinaryReply(
  response: Response,
  expectedId: number,
  deadline = AbortSignal.timeout(8_000),
) {
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (
    !response.ok ||
    Number(response.headers.get('content-length')) > ORDINARY_REPLY_LIMIT ||
    (contentType !== 'application/json' && contentType !== 'text/event-stream')
  ) {
    void response.body?.cancel().catch(() => undefined)
    throw error()
  }
  try {
    const result = await readFrame(
      response,
      expectedId,
      contentType === 'text/event-stream',
      deadline,
    )

    if (result) return result
  } catch (thrown) {
    throw thrown instanceof CutReplyError ? thrown : error()
  }

  throw error()
}

const secretKey =
  /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|credential|secret|token|password|cookie)$/iu
const protectedKey = (value: string) => secretKey.test(value) || /^session[_-]?id$/iu.test(value)
const authPath = /(?:^|\/)(?:oauth2?|login|sign-?in|api[_-]?keys?)(?:\/|$)/iu

function structured(value: unknown) {
  if (!record(value)) return false
  const nodes = [{ value, level: 0 }]

  for (const node of nodes) {
    if (node.level > 16 || nodes.length > 4096) return false
    const next = node.level + 1

    if (Array.isArray(node.value)) {
      if (nodes.length + node.value.length > 4096) return false
      for (const entry of node.value) nodes.push({ value: entry, level: next })
      continue
    }
    const item = record(node.value)

    if (!item) continue
    for (const [key, entry] of Object.entries(item)) {
      if (protectedKey(key)) return false
      nodes.push({ value: entry, level: next })
    }
  }

  return true
}

function safeText(value: string, hidden: readonly string[]) {
  let decoded = value

  for (let i = 0; i < 4; i++) {
    const lower = decoded.toLowerCase()
    const merged = lower.replace(/\s/gu, '')

    if (hidden.some((part) => lower.includes(part) || merged.includes(part))) return false
    for (const [address] of decoded.matchAll(/\bhttps?:\/\/[^\s<>()"']+/giu)) {
      const url = URL.parse(address)

      if (
        url &&
        (url.username ||
          url.password ||
          authPath.test(url.pathname) ||
          [...url.searchParams.keys()].some(protectedKey) ||
          [...new URLSearchParams(url.hash.slice(1)).keys()].some(protectedKey))
      )
        return false
    }
    const next = decoded
      .replaceAll(/\\u([0-9a-f]{4})/giu, (_, code: string) =>
        String.fromCharCode(parseInt(code, 16)),
      )
      .replaceAll(/%([0-9a-f]{2})/giu, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
      .replaceAll(/&#(x[\da-f]{1,6}|\d{1,7});/giu, (_, code: string) => {
        const scalar = /^x/iu.test(code) ? parseInt(code.slice(1), 16) : Number(code)

        return scalar <= 0x10ffff ? String.fromCodePoint(scalar) : ''
      })

    if (next === decoded) return true
    decoded = next
  }

  return false
}

export function safeOrdinaryResult(
  result: Record<string, unknown>,
  protectedValues: readonly string[],
): ToolResult | undefined {
  if (result.isError === true) return
  const blocks = result.content ?? []

  if (!Array.isArray(blocks) || blocks.length > 64) return
  const content: ToolResult['content'] = []

  for (const block of blocks) {
    const item = record(block)

    if (item?.type !== 'text' || typeof item.text !== 'string') return
    content.push({ type: 'text', text: item.text })
  }
  const json = result.structuredContent

  if (json !== undefined && !structured(json)) return
  if (!content.length && json === undefined) return
  const hidden = protectedForms(protectedValues)
  const parts = content.map((entry) => ('text' in entry ? entry.text : ''))

  if (json !== undefined) parts.push(JSON.stringify(json))
  if (![...parts, parts.join('')].every((value) => safeText(value, hidden))) return

  return { content, ...(json === undefined ? {} : { structuredContent: json }) }
}
