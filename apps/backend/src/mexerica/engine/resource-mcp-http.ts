import dns from 'node:dns/promises'

import { z } from 'zod'

import { listRemoteMcpDeclaration } from '@/lib/mcp/remote-declaration'

import { readUniqueMcpMessages } from '../connection-policy-mcp'
import { mcpReflectionGuard } from '../mcp-query-response'
import { createMcpTransport } from '../plugins/mcp-transport'

import type { McpTransport } from '../plugins/mcp-transport'
import type { McpPost } from '@/lib/mcp/remote-declaration'

export const dialMcp = (check: () => Promise<void>): McpTransport =>
  createMcpTransport(async (host, options) => {
    const addresses = await dns.lookup(host, options)

    await check()

    return addresses
  })

export function unavailable(): never {
  throw new Error('MCP unavailable')
}

export function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

const textReply = z.object({
  result: z.object({
    isError: z.literal(false).optional(),
    content: z
      .array(z.object({ type: z.literal('text'), text: z.string() }))
      .min(1)
      .max(64),
  }),
})

async function readJson(
  response: Response,
  budget: { remaining: number },
  signal: AbortSignal,
  id: unknown,
) {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

  if (!reader) return unavailable()
  const chunks: Uint8Array[] = []
  const cancel = () => void reader.cancel().catch(() => false)

  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()

      if (done) break
      budget.remaining -= value.byteLength
      if (budget.remaining < 0) unavailable()
      chunks.push(value)
    }
    const parsed = readUniqueMcpMessages(Buffer.concat(chunks))

    if (!parsed || parsed.batch) return unavailable()

    const message = parsed.messages[0]

    if (
      !record(message) ||
      message.jsonrpc !== '2.0' ||
      message.id !== id ||
      'error' in message ||
      !record(message.result)
    )
      return unavailable()

    return { result: message.result, text: JSON.stringify(message) }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

export async function openResourceMcp(
  endpoint: { url: string; headers: { name: string; value: string }[] },
  transport: McpTransport,
  signal: AbortSignal,
) {
  const { url, headers } = endpoint
  const address = new URL(url)
  const privateValues = [
    address.hostname,
    ...decodeURIComponent(address.pathname)
      .split('/')
      .filter((part) => part && part !== 'mcp'),
  ]

  if (privateValues.length > 8) unavailable()
  const outbound = new Headers({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'accept-encoding': 'identity',
  })

  for (const header of headers) {
    const name = header.name.toLowerCase()

    if (name !== 'authorization' && name !== 'x-api-key') unavailable()
    const value = name === 'authorization' ? /^Bearer (.+)$/i.exec(header.value)?.[1] : header.value

    if (!value || !/^[a-z0-9._~+/-]{8,4096}=*$/i.test(value)) unavailable()
    privateValues.push(name, value)
    outbound.set(name, header.value)
  }
  const state = { initialized: false, remaining: 256 * 1024 }

  async function reply(response: Response, method: unknown, id: unknown) {
    const notify = method === 'notifications/initialized'
    const contentType = response.headers.get('content-type') ?? ''
    const status = response.status

    if (
      signal.aborted ||
      !response.ok ||
      notify ||
      !/^application\/json(?:;|$)/i.test(contentType)
    ) {
      void response.body?.cancel().catch(() => false)
      if (signal.aborted || !notify || status !== 202) return unavailable()
      state.initialized = true

      return { status, contentType, text: '' }
    }
    const { result, text } = await readJson(response, state, signal, id)

    if (method === 'initialize') {
      if (result.protocolVersion !== '2025-03-26') unavailable()
      outbound.set('mcp-protocol-version', '2025-03-26')
      const session = response.headers.get('mcp-session-id')

      if (session !== null) {
        if (!/^[\x21-\x7e]{1,512}$/.test(session)) unavailable()
        outbound.set('mcp-session-id', session)
        privateValues.push(session)
      }
    }

    return { status, contentType, text }
  }
  const post: McpPost = async (_, _headers, body) => {
    if (!record(body)) return unavailable()
    const { method, id } = body

    if (method !== 'initialize' && method !== 'notifications/initialized' && !state.initialized)
      unavailable()
    signal.throwIfAborted()
    const response = await transport(url, {
      headers: new Headers(outbound),
      signal,
      body: JSON.stringify(body),
    })

    return reply(response, method, id)
  }
  const { tools } = await listRemoteMcpDeclaration(url, [], post)
  const clean = mcpReflectionGuard(privateValues)

  function safe(blocks: string[]) {
    const lower = blocks.join('').toLowerCase()

    return (
      !/(?:https?:|bearer\s|authorization|x-api-key|mcp-session-id|api[_ -]?key|access[_ -]?token)/i.test(
        lower,
      ) &&
      !privateValues.some((value) => lower.includes(value.toLowerCase())) &&
      clean(blocks)
    )
  }
  async function call(name: string, args: Record<string, unknown>) {
    const response = await post(
      url,
      {},
      { jsonrpc: '2.0', id: 100, method: 'tools/call', params: { name, arguments: args } },
    )
    const { result } = textReply.parse(JSON.parse(response.text))
    const blocks = result.content.map((part) => part.text)
    const text = blocks.join('\n')

    if (!text || Buffer.byteLength(text) > 32_768 || !safe(blocks)) return unavailable()

    return text
  }

  return { tools, safe, call }
}
