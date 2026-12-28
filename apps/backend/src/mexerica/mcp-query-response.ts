import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { readUniqueMcpMessages } from './connection-policy-mcp'
import { outsideOutputBlocks } from './outside-content'

import type { McpQueryProfile } from './connector-query-tools'
import type { McpQueryId, McpQueryReply } from './mcp-query-rpc'

const MAX_REPLY_BYTES = 512 * 1024
const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.unknown().optional(),
})
const textResult = z.object({
  isError: z.literal(false).optional(),
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })).max(64),
})
const protocol = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u)

const upstreamError = () => new AppError(502, 'mcp_upstream_error', 'Remote MCP query failed')
const rpcError = (id: McpQueryId) => ({
  jsonrpc: '2.0',
  id,
  error: { code: -32000, message: 'Remote MCP query failed' },
})

function normalizeReflectedText(text: string) {
  return text
    .replaceAll(/\\u([0-9a-f]{4})/giu, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replaceAll(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/giu, (_, hex?: string, decimal?: string) => {
      const code = hex ? parseInt(hex, 16) : Number(decimal)

      return code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replaceAll('&amp;', '&')
    .replaceAll(/%([0-9a-f]{2})/giu, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
}

const authKey =
  /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|credential|secret|token|code|key)$/iu
const authPath =
  /(?:^|\/)(?:oauth2?|auth(?:orize|entication)?|login|sign-?in|api[_-]?keys?)(?:\/|$)/iu
const authDiagnostic =
  /^(?:unauthori[sz]ed|forbidden|authentication failed|(?:invalid|missing|expired)\s+(?:api key|access token))\b/iu

function containsAuthOutput(text: string) {
  if (
    text
      .split('\n')
      .some((line) => authDiagnostic.test(line.trimStart().replace(/^error:\s*/iu, '')))
  )
    return true
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>()"']+/giu)) {
    const url = URL.parse(match[0])

    if (!url) continue
    if (
      url.username ||
      url.password ||
      authPath.test(url.pathname) ||
      [...url.searchParams.keys()].some((name) => authKey.test(name)) ||
      [...new URLSearchParams(url.hash.slice(1)).keys()].some((name) => authKey.test(name))
    ) {
      return true
    }
  }

  return false
}

function isSafeQueryText(profile: McpQueryProfile, text: string, hidden: string[]) {
  let current = text

  for (let i = 0; i <= 3; i++) {
    const unwrapped = current.replace(/\s/gu, '')

    if (hidden.some((secret) => current.includes(secret) || unwrapped.includes(secret)))
      return false
    if (profile === 'context7' && containsAuthOutput(current)) return false
    const next = normalizeReflectedText(current)

    if (next === current) return true
    current = next
  }

  return false
}

function canPublishBlocks(profile: McpQueryProfile, blocks: string[], hidden: string[]) {
  const forms = [...blocks, blocks.join(''), blocks.join('\n')]

  return forms.every((text) => isSafeQueryText(profile, text, hidden))
}

function projectReply(
  profile: McpQueryProfile,
  method: McpQueryReply,
  item: z.infer<typeof envelope>,
  hidden: string[],
) {
  if (item.error !== undefined || !item.result) return rpcError(item.id)
  const base = { jsonrpc: '2.0', id: item.id }

  if (method === 'ping') return { ...base, result: {} }
  if (method === 'initialize') {
    const parsed = protocol.safeParse(item.result.protocolVersion)

    return parsed.success
      ? {
          ...base,
          result: {
            protocolVersion: parsed.data,
            capabilities: { tools: {} },
            serverInfo: { name: profile, version: '1' },
          },
        }
      : rpcError(item.id)
  }
  const parsed = textResult.safeParse(item.result)

  if (!parsed.success) return rpcError(item.id)
  const blocks = parsed.data.content.map(({ text }) => text)

  if (!canPublishBlocks(profile, blocks, hidden)) return rpcError(item.id)

  return { ...base, result: { content: parsed.data.content } }
}

function withOutsideBlock(reply: ReturnType<typeof projectReply>) {
  return 'result' in reply && 'content' in reply.result && reply.result.content
    ? { ...reply, result: { content: [...outsideOutputBlocks(), ...reply.result.content] } }
    : reply
}

function replyCollector(
  profile: McpQueryProfile,
  expected: Map<McpQueryId, McpQueryReply>,
  hidden: string[],
) {
  const replies = new Map<McpQueryId, ReturnType<typeof projectReply>>()

  return {
    push(text: string) {
      const frame = readUniqueMcpMessages(new TextEncoder().encode(text))

      if (!frame) throw upstreamError()
      for (const message of frame.messages) {
        const parsed = envelope.safeParse(message)

        if (!parsed.success) continue
        const method = expected.get(parsed.data.id)

        if (!method) continue
        if (replies.has(parsed.data.id)) throw upstreamError()
        replies.set(parsed.data.id, projectReply(profile, method, parsed.data, hidden))
      }
    },
    complete: () => replies.size === expected.size,
    values() {
      const ids = [...expected.keys()]
      const results = ids.map((id) => replies.get(id) ?? rpcError(id))
      const blocks = results.flatMap((reply) =>
        'result' in reply && 'content' in reply.result && reply.result.content
          ? reply.result.content.map(({ text }) => text)
          : [],
      )

      return canPublishBlocks(profile, blocks, hidden)
        ? results.map(withOutsideBlock)
        : ids.map(rpcError)
    },
  }
}

function eventData(event: string) {
  return event
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')
}

async function readReplyBody(response: Response, collect: ReturnType<typeof replyCollector>) {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

  if (!reader) throw upstreamError()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const stream = response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')
  let buffer = ''
  let bytes = 0

  try {
    while (!collect.complete()) {
      const { value, done } = await reader.read()

      if (done) {
        buffer += decoder.decode()
        const data = stream ? eventData(buffer.replaceAll('\r\n', '\n')) : buffer

        if (data.trim()) collect.push(data)
        break
      }
      bytes += value.byteLength
      if (bytes > MAX_REPLY_BYTES) throw upstreamError()
      buffer += decoder.decode(value, { stream: true })
      if (!stream) continue
      buffer = buffer.replaceAll('\r\n', '\n')
      let end = buffer.indexOf('\n\n')

      while (end !== -1 && !collect.complete()) {
        const data = eventData(buffer.slice(0, end))

        if (data.trim()) collect.push(data)
        buffer = buffer.slice(end + 2)
        end = buffer.indexOf('\n\n')
      }
    }
  } catch {
    throw upstreamError()
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}

function secretEncodings(secret: string) {
  const bytes = Buffer.from(secret)

  if (bytes.length < 8) {
    return [secret, bytes.toString('base64'), bytes.toString('base64url')]
  }

  return [
    secret,
    ...[0, 1, 2].flatMap((offset) => {
      const groupStart = Math.ceil((offset * 8) / 6)
      const groupEnd = Math.floor(((offset + bytes.length) * 8) / 6)
      const value = Buffer.concat([Buffer.alloc(offset), bytes])

      return [
        value.toString('base64').slice(groupStart, groupEnd),
        value.toString('base64url').slice(groupStart, groupEnd),
      ]
    }),
  ]
}

export async function queryMcpResponse(args: {
  response: Response
  profile: McpQueryProfile
  expected: Map<McpQueryId, McpQueryReply>
  batch: boolean
  protectedValues: string[]
}) {
  const { response, expected } = args
  const headers = { 'Cache-Control': 'no-store' }

  if (!response.ok || expected.size === 0) {
    void response.body?.cancel().catch(() => undefined)
    if (response.status === 404) return new Response(null, { status: 404, headers })
    if (!response.ok) throw upstreamError()

    return new Response(null, { status: 202, headers })
  }
  const hidden = [...new Set(args.protectedValues.filter(Boolean).flatMap(secretEncodings))]
  const collect = replyCollector(args.profile, expected, hidden)

  await readReplyBody(response, collect)
  const replies = collect.values()

  return Response.json(args.batch ? replies : replies[0], { headers })
}
