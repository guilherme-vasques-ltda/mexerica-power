// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { declarationBytes } from './declaration-budget'
import {
  MAX_DECLARATION_RESPONSE_BYTES,
  mcpMessageFromHttp,
  readMcpHttpStream,
  requestMetadata,
  RESPONSE_TOO_LARGE,
} from './http-response'

import type { McpToolDeclaration } from './declaration-budget'
import type { McpHttpResponse, ReadMcpResponseOptions } from './http-response'

export { mcpMessageFromHttp }
export type { McpHttpResponse }

export type McpPost = (
  url: string,
  headers: Record<string, string>,
  body: unknown,
) => Promise<McpHttpResponse>

export type ListRemoteMcpOptions = {
  strict?: boolean
  protect?: (value: string) => void
}

const PROTOCOL = '2025-03-26'
const MAX_TOOL_LIST_PAGES = 20
const ENDLESS = 'its tools/list pages did not end'
const PROTOCOL_VERSION_HEADER = /^[\x21-\x7e]{1,64}$/
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EAI_AGAIN',
])

export class McpListError extends Error {}

function statusReason(status: number): string {
  if (status === 405) {
    return (
      'the server answered HTTP 405 to POST, as a legacy HTTP+SSE endpoint does. Only ' +
      'Streamable HTTP is supported: use its Streamable HTTP endpoint (often /mcp) instead'
    )
  }
  if (status >= 300 && status < 400) {
    return `the server redirected (HTTP ${String(status)}), which is not followed`
  }

  return `the server answered HTTP ${String(status)}`
}

export function mcpListFailure(err: unknown): string {
  if (err instanceof McpListError) return err.message
  const { name, cause, code } = (err ?? {}) as {
    name?: unknown
    cause?: { name?: unknown }
    code?: unknown
  }

  if (name === 'TimeoutError' || cause?.name === 'TimeoutError') {
    return 'the server did not answer within 8 seconds'
  }

  return typeof code === 'string' && CONNECTION_CODES.has(code)
    ? `the connection failed (${code})`
    : 'the connection failed'
}

function messageIdOf(message: unknown): unknown {
  return message && typeof message === 'object' ? (message as { id?: unknown }).id : undefined
}

function resultOf(message: unknown): Record<string, unknown> | undefined {
  if (!message || typeof message !== 'object') return undefined
  const result = (message as { result?: unknown }).result

  return result && typeof result === 'object' && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : undefined
}

export function instructionsOf(message: unknown): string {
  const instructions = resultOf(message)?.instructions

  return typeof instructions === 'string' ? instructions : ''
}

export function toolsOf(message: unknown): McpToolDeclaration[] {
  const tools = resultOf(message)?.tools

  if (!Array.isArray(tools)) return []

  return tools.flatMap((tool) => {
    if (!tool || typeof tool !== 'object') return []
    const record = tool as Record<string, unknown>

    if (typeof record.name !== 'string' || !record.name) return []

    return [
      {
        name: record.name,
        ...(typeof record.description === 'string' ? { description: record.description } : {}),
        ...(record.inputSchema !== undefined ? { inputSchema: record.inputSchema } : {}),
        ...(record.outputSchema !== undefined ? { outputSchema: record.outputSchema } : {}),
      },
    ]
  })
}

function nextCursorOf(message: unknown): string | undefined {
  const cursor = resultOf(message)?.nextCursor

  return typeof cursor === 'string' && cursor.length > 0 ? cursor : undefined
}

function rpcErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown }).code

  return typeof code === 'number'
    ? `the server returned JSON-RPC error ${String(code)}`
    : 'the server returned a JSON-RPC error'
}

function readMessage(response: McpHttpResponse, expectedId?: number | string): unknown {
  if (response.status < 200 || response.status >= 300) {
    throw new McpListError(statusReason(response.status))
  }
  let message: unknown

  try {
    message = mcpMessageFromHttp(response.contentType, response.text, expectedId)
  } catch {
    throw new McpListError('the response was not valid JSON')
  }
  if (
    !message ||
    typeof message !== 'object' ||
    (expectedId !== undefined && messageIdOf(message) !== expectedId)
  ) {
    throw new McpListError('the response had no JSON-RPC message')
  }
  const error = (message as { error?: unknown }).error

  if (error) throw new McpListError(rpcErrorMessage(error))

  return message
}

function validateNotificationResponse(response: McpHttpResponse): void {
  if (response.status < 200 || response.status >= 300) {
    throw new McpListError(statusReason(response.status))
  }
  const body = response.text.trim()

  if (!body) return
  try {
    const parsed = mcpMessageFromHttp(response.contentType, body)

    if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
      throw new McpListError(rpcErrorMessage(parsed.error))
    }
  } catch (err) {
    if (err instanceof McpListError) throw err
  }
}

export async function pinnedPost(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<McpHttpResponse> {
  const signal = AbortSignal.timeout(8_000)
  const response = await pinnedFetch(url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  })

  return await readMcpHttpResponse(response, MAX_DECLARATION_RESPONSE_BYTES, {
    ...requestMetadata(body),
    signal,
  })
}

export async function readMcpHttpResponse(
  response: Response,
  maxBytes = MAX_DECLARATION_RESPONSE_BYTES,
  options: Omit<ReadMcpResponseOptions, 'onTooLarge'> = {},
): Promise<McpHttpResponse> {
  return await readMcpHttpStream(response, maxBytes, {
    ...options,
    onTooLarge: () => new McpListError(RESPONSE_TOO_LARGE),
  })
}

function negotiatedProtocolVersion(init: unknown, strict: boolean): string | undefined {
  const version = resultOf(init)?.protocolVersion

  if (typeof version === 'string' && PROTOCOL_VERSION_HEADER.test(version)) return version
  if (strict) throw new McpListError('the server returned an invalid initialize response')

  return undefined
}

async function openMcpSession(
  url: string,
  headers: { name: string; value: string }[],
  post: McpPost,
  options: ListRemoteMcpOptions,
): Promise<{ follow: Record<string, string>; instructions: string }> {
  const strict = Boolean(options.strict)
  const base = Object.fromEntries(headers.map((header) => [header.name, header.value]))
  const opened = await post(url, base, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'nuphos', version: '0' },
    },
  })
  const init = readMessage(opened, 1)
  const protocolVersion = negotiatedProtocolVersion(init, strict)
  const follow: Record<string, string> = {
    ...base,
    ...(opened.sessionId ? { 'mcp-session-id': opened.sessionId } : {}),
    ...(protocolVersion ? { 'mcp-protocol-version': protocolVersion } : {}),
  }

  if (opened.sessionId) options.protect?.(opened.sessionId)
  const notice = { jsonrpc: '2.0', method: 'notifications/initialized' }

  if (strict) validateNotificationResponse(await post(url, follow, notice))
  else await post(url, follow, notice).catch(() => null)

  return { follow, instructions: instructionsOf(init) }
}

/**
 * `initialize` plus `tools/list` for one remote server. Failures name no header
 * and no response body: both can echo a credential. See `mcpListFailure`.
 */
export async function listRemoteMcpDeclaration(
  url: string,
  headers: { name: string; value: string }[],
  post: McpPost = pinnedPost,
  maxBytes?: number,
  protectOrOptions?: ((value: string) => void) | ListRemoteMcpOptions,
): Promise<{ tools: McpToolDeclaration[]; instructions: string; truncated?: true }> {
  const options: ListRemoteMcpOptions =
    typeof protectOrOptions === 'function'
      ? { protect: protectOrOptions }
      : (protectOrOptions ?? {})
  const strict = Boolean(options.strict)
  const { follow, instructions } = await openMcpSession(url, headers, post, options)
  const tools: McpToolDeclaration[] = []
  const seenCursors = new Set<string>()
  let cursor: string | undefined

  for (let page = 0; page < MAX_TOOL_LIST_PAGES; page++) {
    const id = page + 2
    const listed = readMessage(
      await post(url, follow, {
        jsonrpc: '2.0',
        id,
        method: 'tools/list',
        ...(cursor ? { params: { cursor } } : {}),
      }),
      id,
    )

    if (strict && !Array.isArray(resultOf(listed)?.tools)) {
      throw new McpListError('the server did not return a valid tools list')
    }
    tools.push(...toolsOf(listed))
    const nextCursor = nextCursorOf(listed)

    if (maxBytes !== undefined && declarationBytes(tools, instructions) > maxBytes) {
      return { tools, instructions, ...(nextCursor ? { truncated: true } : {}) }
    }
    if (!nextCursor) return { tools, instructions }
    if (seenCursors.has(nextCursor)) throw new McpListError(ENDLESS)
    seenCursors.add(nextCursor)
    cursor = nextCursor
  }

  throw new McpListError(ENDLESS)
}
