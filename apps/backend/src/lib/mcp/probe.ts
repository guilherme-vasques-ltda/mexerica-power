// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'

import {
  listRemoteMcpDeclaration,
  McpListError,
  mcpListFailure,
  readMcpHttpResponse,
} from './remote-declaration'
import { mcpServerUrlReason } from './team-servers'

import type { McpPost } from './remote-declaration'

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_MAX_BYTES = 256 * 1024
const MAX_PROBE_TOOLS = 200
const MAX_TOOL_NAME_LENGTH = 128
const MAX_TOOL_DESCRIPTION_LENGTH = 240

export type McpProbeTool = {
  name: string
  description?: string
}

export type McpProbeStatus =
  'ok' | 'unreachable' | 'auth_error' | 'protocol_error' | 'timeout' | 'blocked'

export type McpProbeResult =
  | {
      ok: true
      status: 'ok'
      latencyMs: number
      tools: McpProbeTool[]
      toolCount: number
      truncated?: boolean
    }
  | {
      ok: false
      status: Exclude<McpProbeStatus, 'ok'>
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

function sanitizeDescription(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const collapsed = raw.replace(/\s+/gu, ' ').trim()

  if (!collapsed) return undefined
  if (collapsed.length <= MAX_TOOL_DESCRIPTION_LENGTH) return collapsed

  return `${collapsed.slice(0, MAX_TOOL_DESCRIPTION_LENGTH - 1).trimEnd()}…`
}

function sanitizeTools(
  rawTools: { name: string; description?: string }[],
  declarationTruncated?: boolean,
): { tools: McpProbeTool[]; toolCount: number; truncated: boolean } {
  const truncated = Boolean(declarationTruncated) || rawTools.length > MAX_PROBE_TOOLS
  const tools = rawTools.slice(0, MAX_PROBE_TOOLS).map((tool) => {
    const name = tool.name.trim().slice(0, MAX_TOOL_NAME_LENGTH)
    const description = sanitizeDescription(tool.description)

    return description ? { name, description } : { name }
  })

  return { tools, toolCount: rawTools.length, truncated }
}

function httpFailure(status: number): {
  status: Exclude<McpProbeStatus, 'ok'>
  error: string
} {
  if (status === 401) {
    return {
      status: 'auth_error',
      error: 'The server answered HTTP 401. Check your authentication headers or sign-in.',
    }
  }
  if (status === 403) {
    return {
      status: 'auth_error',
      error: 'The server answered HTTP 403. Check your credentials and permissions.',
    }
  }
  if (status === 405) {
    return {
      status: 'protocol_error',
      error:
        'The server answered HTTP 405 to POST, as a legacy HTTP+SSE endpoint does. Only ' +
        'Streamable HTTP is supported: use its Streamable HTTP endpoint (often /mcp) instead.',
    }
  }
  if (status >= 300 && status < 400) {
    return {
      status: 'blocked',
      error: `The server redirected (HTTP ${String(status)}), which is not allowed.`,
    }
  }

  return {
    status: 'unreachable',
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
      latencyMs,
      error: err.status === 400 ? capitalize(err.message) : 'Could not resolve host.',
    }
  }
  if (httpStatus !== undefined) {
    const failure = httpFailure(httpStatus)

    return {
      ok: false,
      status: failure.status,
      latencyMs,
      httpStatus,
      error: failure.error,
    }
  }
  if (isTimeoutError(err)) {
    return {
      ok: false,
      status: 'timeout',
      latencyMs,
      error: `The server did not answer within ${String(Math.round(timeoutMs / 1000))} seconds.`,
    }
  }
  if (err instanceof McpListError) {
    return {
      ok: false,
      status: 'protocol_error',
      latencyMs,
      error: capitalize(err.message),
    }
  }

  return {
    ok: false,
    status: 'unreachable',
    latencyMs,
    error: capitalize(mcpListFailure(err)),
  }
}

/**
 * Probes a remote Streamable HTTP MCP server before saving: validates the URL,
 * performs `initialize` + `tools/list` over `pinnedFetch` (DNS-pinned, SSRF-guarded,
 * no redirects), and returns either discovered tools or a sanitized error that never
 * leaks header names, header values, or raw upstream response bodies.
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
      latencyMs: elapsed(),
      error: capitalize(blocked),
    }
  }

  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = deps.maxBytes ?? DEFAULT_MAX_BYTES
  const fetchUpstream = deps.fetch ?? pinnedFetch
  const deadline = AbortSignal.timeout(timeoutMs)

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

      return await readMcpHttpResponse(response)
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
      listRemoteMcpDeclaration(input.url, input.headers, post, maxBytes),
      expired,
    ])
    const { tools, toolCount, truncated } = sanitizeTools(declaration.tools, declaration.truncated)

    return {
      ok: true,
      status: 'ok',
      latencyMs: elapsed(),
      tools,
      toolCount,
      ...(truncated ? { truncated: true } : {}),
    }
  } catch (err) {
    return mapProbeError(err, httpStatus, timeoutMs, elapsed())
  } finally {
    if (onAbort) deadline.removeEventListener('abort', onAbort)
  }
}
