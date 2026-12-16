// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import dns from 'node:dns/promises'

import { z } from 'zod'

import { isBlockedAddress, pinnedRequest } from '../../lib/net/safe-outbound'
import {
  extractOAuthErrorCode,
  extractOAuthErrorDescription,
  extractWwwAuthenticateErrorCode,
  extractWwwAuthenticateErrorDescription,
  isRevokedRefreshError,
} from '../oauth-refresh-errors'

import { Rejected } from './adapter'

import type { RejectionReason } from './adapter'
import type { HostLookup } from '../../lib/net/safe-outbound'

export type McpTransport = (
  url: string,
  init: { headers: Headers; body: string; signal: AbortSignal },
) => Promise<Response>

/** Resolve once, reject every private answer, and pin the TLS connection to that answer. */
export function createMcpTransport(lookup: HostLookup = dns.lookup): McpTransport {
  return async (raw, init) => {
    const url = new URL(raw)
    const addresses = await lookup(url.hostname, { all: true, verbatim: true })

    if (!addresses.length || addresses.some(({ address }) => isBlockedAddress(address))) {
      throw new Rejected('MCP destination blocked')
    }
    init.signal.throwIfAborted()
    const target = addresses.find(({ family }) => family === 4) ?? addresses[0]!

    return await pinnedRequest({
      url,
      method: 'POST',
      ...init,
      target: { ...target, hostname: url.hostname },
    })
  }
}

const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
})
const resultSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z
    .array(z.object({ type: z.string(), text: z.string().optional() }).passthrough())
    .optional(),
})
const versions = new Set(['2025-11-25', '2025-06-18', '2025-03-26'])
const byteLimit = 1024 * 1024
const errorInspectByteLimit = 4096

function reasonForCode(code?: string, description?: string): RejectionReason | undefined {
  if (code === 'insufficient_scope') return 'insufficient_scope'

  return isRevokedRefreshError(code, description) ? 'credential_rejected' : undefined
}

/** Inspect bounded error metadata without retaining or exposing upstream headers, URLs or bodies. */
async function classifyMcpRejection(response: Response): Promise<RejectionReason | undefined> {
  const wwwAuth = response.headers.get('www-authenticate')
  const headerReason = reasonForCode(
    extractWwwAuthenticateErrorCode(wwwAuth),
    extractWwwAuthenticateErrorDescription(wwwAuth),
  )

  if (headerReason) {
    await response.body?.cancel().catch(() => {})

    return headerReason
  }
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

  if (!reader) return undefined
  const decoder = new TextDecoder()
  let text = ''
  let size = 0

  try {
    while (size < errorInspectByteLimit) {
      const part = await reader.read()

      if (part.done) break
      const slice = part.value.subarray(0, errorInspectByteLimit - size)

      size += slice.byteLength
      text += decoder.decode(slice, { stream: true })
    }
    text += decoder.decode()
  } catch {
    return undefined
  } finally {
    await reader.cancel().catch(() => {})
  }

  return reasonForCode(extractOAuthErrorCode(text), extractOAuthErrorDescription(text))
}

async function readReply(response: Response, id: number): Promise<unknown> {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

  if (!reader) throw new Error('Empty MCP response')
  const sse = response.headers.get('content-type')?.includes('text/event-stream')
  const decoder = new TextDecoder()
  let body = ''
  let size = 0

  try {
    while (true) {
      const part = await reader.read()

      if (part.done) break
      size += part.value.byteLength
      if (size > byteLimit) throw new Error('MCP response too large')
      body = (body + decoder.decode(part.value, { stream: true })).replaceAll('\r\n', '\n')
      if (sse) {
        let end: number

        while ((end = body.indexOf('\n\n')) >= 0) {
          const event = body.slice(0, end)

          body = body.slice(end + 2)
          const data = event
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n')

          if (!data) continue
          const parsed = envelope.safeParse(JSON.parse(data))

          if (parsed.success && parsed.data.id === id) return unwrap(parsed.data)
        }
      }
    }
    if (sse) throw new Error('Incomplete MCP response')
    const parsed = envelope.parse(JSON.parse(body + decoder.decode()))

    if (parsed.id !== id) throw new Error('Mismatched MCP response')

    return unwrap(parsed)
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function unwrap(value: z.infer<typeof envelope>): unknown {
  // Tool errors can follow partial execution: never interpret their text as permission to retry.
  if (value.error !== undefined || value.result === undefined) throw new Error('MCP request failed')

  return value.result
}

export class McpClient {
  private session?: string
  private version = '2025-03-26'
  private nextId = 0
  constructor(
    private readonly endpoint: string,
    private readonly token: string,
    private readonly transport: McpTransport,
  ) {
    if (!/^[\x21-\x7e]{1,8192}$/.test(token)) throw new Rejected('Invalid MCP credential')
  }

  private async request(method: string, params: unknown, notification = false): Promise<unknown> {
    const id = ++this.nextId
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('MCP timeout'))
      }, 20_000)
    })
    const operation = async () => {
      const headers = new Headers({
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': this.version,
        'Accept-Encoding': 'identity',
      })

      if (this.session) headers.set('Mcp-Session-Id', this.session)
      const response = await this.transport(this.endpoint, {
        headers,
        signal: controller.signal,
        body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id }), method, params }),
      })

      if (!response.ok) {
        if (response.status === 401) {
          await response.body?.cancel().catch(() => {})
          throw new Rejected('MCP request denied', 401, true, 'credential_rejected')
        }
        if (response.status === 403 || response.status === 400) {
          const reason =
            (await classifyMcpRejection(response)) ??
            (response.status === 403 ? 'insufficient_scope' : undefined)

          throw new Rejected(
            reason === 'insufficient_scope' ? 'MCP permission denied' : 'MCP request denied',
            response.status,
            reason === 'credential_rejected',
            reason,
          )
        }
        await response.body?.cancel().catch(() => {})
        if (response.status === 404) throw new Rejected('MCP request denied', response.status)
        throw new Error('MCP transport failed')
      }
      const session = response.headers.get('Mcp-Session-Id')

      if (session) {
        if (!/^[\x21-\x7e]{1,512}$/.test(session)) throw new Error('Invalid MCP session')
        this.session = session
      }
      if (notification) {
        await response.body?.cancel()

        return
      }

      return await readReply(response, id)
    }

    try {
      return await Promise.race([operation(), timeout])
    } catch (error) {
      if (error instanceof Rejected)
        throw new Rejected(
          error.reason === 'insufficient_scope' ? 'MCP permission denied' : 'MCP request denied',
          error.status,
          error.reauthorizationRequired,
          error.reason,
        )
      // eslint-disable-next-line preserve-caught-error -- Transport causes can contain credentials.
      throw new Error('MCP request failed; outcome may be unknown')
    } finally {
      clearTimeout(timer)
      controller.abort()
    }
  }

  async initialize(): Promise<void> {
    const result = await this.request('initialize', {
      protocolVersion: this.version,
      capabilities: {},
      clientInfo: { name: 'mexerica-native-coding', version: '1.0.0' },
    })
    const parsed = z.object({ protocolVersion: z.string() }).safeParse(result)

    if (!parsed.success || !versions.has(parsed.data.protocolVersion))
      throw new Rejected('Unsupported MCP version')
    this.version = parsed.data.protocolVersion
    await this.request('notifications/initialized', {}, true)
  }

  async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const result = resultSchema.safeParse(
      await this.request('tools/call', { name, arguments: args }),
    )

    if (!result.success || result.data.isError)
      throw new Error('MCP tool failed; outcome may be unknown')
    if (result.data.structuredContent !== undefined) return result.data.structuredContent
    const texts = result.data.content?.filter((part) => part.type === 'text')

    if (texts?.length !== 1 || !texts[0]?.text) throw new Error('Invalid MCP tool response')
    try {
      return JSON.parse(texts[0].text) as unknown
    } catch {
      throw new Error('Invalid MCP tool response')
    }
  }
}
