// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'

import { MAX_DECLARATION_RESPONSE_BYTES, requestMetadata } from './http-response'
import { sanitizeProbeTools } from './probe-sanitize'
import {
  listRemoteMcpDeclaration,
  McpListError,
  mcpListFailure,
  readMcpHttpResponse,
} from './remote-declaration'
import { mcpServerUrlReason } from './team-servers'

import type { McpProbeTool } from './probe-sanitize'
import type { McpPost } from './remote-declaration'

export type { McpProbeTool }

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_MAX_BYTES = 256 * 1024

export type McpProbeStatus =
  'ok' | 'unreachable' | 'auth_error' | 'protocol_error' | 'timeout' | 'blocked'

export type McpProbeErrorCode =
  | 'url_blocked'
  | 'dns_blocked'
  | 'dns_unresolved'
  | 'redirect_blocked'
  | 'auth_unauthorized'
  | 'auth_forbidden'
  | 'legacy_sse_unsupported'
  | 'http_error'
  | 'timeout'
  | 'unsupported_protocol'
  | 'response_too_large'
  | 'invalid_protocol'
  | 'connection_failed'

export type McpProbeResult =
  | {
      ok: true
      status: 'ok'
      latencyMs: number
      tools: McpProbeTool[]
      /** Total number of tools when pagination finished; omitted when `partial` is true. */
      toolCount?: number
      /** True when pagination stopped before the last page (size budget reached). */
      partial?: boolean
      /** True when the returned `tools` array was capped for display. */
      truncated?: boolean
    }
  | {
      ok: false
      status: Exclude<McpProbeStatus, 'ok'>
      errorCode: McpProbeErrorCode
      latencyMs: number
      error: string
      httpStatus?: number
    }

export type McpProbeInput = {
  url: string
  headers: { name: string; value: string }[]
}

export type McpProbeDeps = {
  post?: McpPost
  fetch?: typeof pinnedFetch
  timeoutMs?: number
  maxBytes?: number
  now?: () => number
}

function capitalize(text: string): string {
  if (!text) return text
  const first = text.slice(0, 1).toUpperCase() + text.slice(1)

  return first.endsWith('.') ? first : `${first}.`
}

function isTimeoutError(err: unknown): boolean {
  const { name, cause } = (err ?? {}) as { name?: unknown; cause?: { name?: unknown } }

  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    cause?.name === 'TimeoutError' ||
    cause?.name === 'AbortError'
  )
}

function httpFailure(status: number): {
  status: Exclude<McpProbeStatus, 'ok'>
  errorCode: McpProbeErrorCode
  error: string
} {
  if (status === 401) {
    return {
      status: 'auth_error',
      errorCode: 'auth_unauthorized',
      error: 'The server answered HTTP 401. Check your authentication headers or sign-in.',
    }
  }
  if (status === 403) {
    return {
      status: 'auth_error',
      errorCode: 'auth_forbidden',
      error: 'The server answered HTTP 403. Check your credentials and permissions.',
    }
  }
  if (status === 405) {
    return {
      status: 'protocol_error',
      errorCode: 'legacy_sse_unsupported',
      error:
        'The server answered HTTP 405 to POST, as a legacy HTTP+SSE endpoint does. Only ' +
        'Streamable HTTP is supported: use its Streamable HTTP endpoint (often /mcp) instead.',
    }
  }
  if (status >= 300 && status < 400) {
    return {
      status: 'blocked',
      errorCode: 'redirect_blocked',
      error: `The server redirected (HTTP ${String(status)}), which is not allowed.`,
    }
  }

  return {
    status: 'unreachable',
    errorCode: 'http_error',
    error: `The server answered HTTP ${String(status)}.`,
  }
}

function mapProbeError(
  err: unknown,
  httpStatus: number | undefined,
  timeoutMs: number,
  latencyMs: number,
): Extract<McpProbeResult, { ok: false }> {
  if (err instanceof OutboundBlockedError) {
    return {
      ok: false,
      status: err.status === 400 ? 'blocked' : 'unreachable',
      errorCode: err.status === 400 ? 'dns_blocked' : 'dns_unresolved',
      latencyMs,
      error: err.status === 400 ? capitalize(err.message) : 'Could not resolve host.',
    }
  }
  if (httpStatus !== undefined) {
    const failure = httpFailure(httpStatus)

    return {
      ok: false,
      status: failure.status,
      errorCode: failure.errorCode,
      latencyMs,
      httpStatus,
      error: failure.error,
    }
  }
  if (isTimeoutError(err)) {
    return {
      ok: false,
      status: 'timeout',
      errorCode: 'timeout',
      latencyMs,
      error: `The server did not answer within ${String(Math.round(timeoutMs / 1000))} seconds.`,
    }
  }
  if (err instanceof McpListError) {
    return {
      ok: false,
      status: 'protocol_error',
      errorCode: err.code,
      latencyMs,
      error: capitalize(err.message),
    }
  }

  return {
    ok: false,
    status: 'unreachable',
    errorCode: 'connection_failed',
    latencyMs,
    error: capitalize(mcpListFailure(err)),
  }
}

/**
 * Probes a remote Streamable HTTP MCP server before saving: validates the URL,
 * performs strict `initialize` + `notifications/initialized` + `tools/list` over
 * `pinnedFetch` (DNS-pinned, SSRF-guarded, no redirects, incremental SSE reading),
 * and suppresses header values, Bearer tokens, and MCP session IDs before returning.
 */
export async function probeRemoteMcpServer(
  input: McpProbeInput,
  deps: McpProbeDeps = {},
): Promise<McpProbeResult> {
  const now = deps.now ?? Date.now
  const startedAt = now()
  const elapsed = () => Math.max(0, Math.round(now() - startedAt))

  const blocked = mcpServerUrlReason(input.url)

  if (blocked) {
    return {
      ok: false,
      status: 'blocked',
      errorCode: 'url_blocked',
      latencyMs: elapsed(),
      error: capitalize(blocked),
    }
  }

  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = deps.maxBytes ?? DEFAULT_MAX_BYTES
  const fetchUpstream = deps.fetch ?? pinnedFetch
  const deadline = AbortSignal.timeout(timeoutMs)
  const protectedValues = input.headers.map((header) => header.value)

  let httpStatus: number | undefined

  const basePost: McpPost =
    deps.post ??
    (async (url, headers, body) => {
      deadline.throwIfAborted()
      const response = await fetchUpstream(url, {
        method: 'POST',
        headers: {
          ...headers,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
        signal: deadline,
      })

      return await readMcpHttpResponse(response, MAX_DECLARATION_RESPONSE_BYTES, {
        ...requestMetadata(body),
        signal: deadline,
      })
    })

  const post: McpPost = async (url, headers, body) => {
    deadline.throwIfAborted()
    const reply = await basePost(url, headers, body)

    if (reply.status < 200 || reply.status >= 300) {
      httpStatus = reply.status
    }

    return reply
  }

  let onAbort: (() => void) | undefined
  const expired = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(Object.assign(new Error('Probe timed out'), { name: 'TimeoutError' }))
    }
    deadline.addEventListener('abort', onAbort, { once: true })
  })

  try {
    const declaration = await Promise.race([
      listRemoteMcpDeclaration(input.url, input.headers, post, maxBytes, {
        strict: true,
        protect: (secret) => {
          protectedValues.push(secret)
        },
      }),
      expired,
    ])
    const { tools, toolCount, partial, truncated } = sanitizeProbeTools(
      declaration.tools,
      protectedValues,
      declaration.truncated,
    )

    return {
      ok: true,
      status: 'ok',
      latencyMs: elapsed(),
      tools,
      ...(toolCount !== undefined ? { toolCount } : {}),
      ...(partial ? { partial: true } : {}),
      ...(truncated ? { truncated: true } : {}),
    }
  } catch (err) {
    return mapProbeError(err, httpStatus, timeoutMs, elapsed())
  } finally {
    if (onAbort) deadline.removeEventListener('abort', onAbort)
  }
}
