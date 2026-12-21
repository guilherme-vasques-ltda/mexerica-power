import { AppError } from '@/lib/errors'
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'
import { pauseConversationTurnTimeout } from '@/mexerica/mcp-extras/turn-timeout-pause'

import { mcpCallAuditActive } from './capabilities'
import { deferAudit, safely } from './measure'
import { EXTERNAL_TOOL } from './record'
import { recordMcpCall } from './store'

import type { ProxyElicitationDeps } from '@/mexerica/mcp-extras/proxy-elicitation'
import type { McpCallErrorClass, McpCallRecord, McpCallStatus } from './record'

export type McpCallSubject = Pick<McpCallRecord, 'teamId' | 'sessionId' | 'serverKind' | 'serverId'>

export type McpCallDeps = {
  record?: (input: unknown) => Promise<unknown>
  now?: () => number
  enabled?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The id and tool name of the one `tools/call` a request body carries; read after the reply. */
function toolsCallOf(body: Uint8Array | undefined) {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return false
  const message = parsed.messages[0]

  return isRecord(message) && message.jsonrpc === '2.0' && message.method === 'tools/call'
}

export function httpErrorClass(status: number): McpCallErrorClass {
  return status >= 500 ? 'http-server' : 'http-client'
}

const timedOut = (reason: unknown) =>
  reason instanceof Error && (reason.name === 'TimeoutError' || reason.name === 'AbortError')

/** An enumerated class for a failure raised while forwarding; never the error's own text. */
export function failureClass(error: unknown, clientAborted = false): McpCallErrorClass {
  if (clientAborted) return 'cancelled'
  if (error instanceof AppError) {
    if (error.code === 'outbound_blocked') return 'blocked'
    if (error.code === 'connection_policy_denied') return 'policy'
    if (error.code === 'upstream_redirect_blocked') return 'redirect'
    if (error.code === 'mcp_upstream_error') return 'unreachable'

    return 'internal'
  }

  return timedOut(error) ? 'timeout' : 'internal'
}

export type Outcome = {
  status: McpCallStatus
  errorClass?: McpCallErrorClass
}

export type ExternalCall = {
  /** Forwards, timing it; the reply goes back untouched and the record is written after it. */
  around(signal: AbortSignal, send: () => Promise<Response>): Promise<Response>
  /** The approval-wait hook wrapped so the person's answer time is left out of the duration. */
  elicitation(deps: ProxyElicitationDeps | undefined): ProxyElicitationDeps
}

/**
 * Observes one request going to a team's own MCP server. Before the forward it does nothing but
 * keep references: the request body is read, and the record built, only after the reply is on
 * its way. The reply body is never read; the status comes from the HTTP status alone.
 */
export function externalCall(
  body: Uint8Array | undefined,
  teamId: string,
  sessionId: string,
  server: { _id: { toHexString(): string } },
  deps: McpCallDeps = {},
): ExternalCall | undefined {
  if (!(deps.enabled ?? mcpCallAuditActive())) return
  const now = () => safely(deps.now ?? (() => performance.now())) ?? 0
  const record = deps.record ?? ((input: unknown) => recordMcpCall(input))
  const startedAt = new Date()
  let t0 = 0
  let waited = 0
  let done = false
  const finish = (outcome: Outcome, measuredDuration: boolean) => {
    if (done) return
    done = true
    const end = measuredDuration ? now() : 0

    deferAudit(() => {
      if (!toolsCallOf(body)) return

      return record({
        teamId,
        sessionId,
        serverKind: 'external',
        serverId: server._id.toHexString(),
        toolName: EXTERNAL_TOOL,
        startedAt,
        ...(measuredDuration ? { durationMs: Math.max(0, end - t0 - waited) } : {}),
        ...outcome,
      })
    })
  }

  return {
    async around(signal, send) {
      t0 = now()
      try {
        const response = await send()

        finish(
          response.ok
            ? { status: 'ok' }
            : { status: 'failed', errorClass: httpErrorClass(response.status) },
          true,
        )

        return response
      } catch (error) {
        finish({ status: 'failed', errorClass: failureClass(error, signal.aborted) }, false)
        throw error
      }
    },
    elicitation(base) {
      const pause = base?.pauseTurn ?? pauseConversationTurnTimeout

      return {
        ...base,
        pauseTurn: ((...args: Parameters<typeof pauseConversationTurnTimeout>) => {
          const since = now()
          const release = pause(...args)

          return () => {
            waited += now() - since
            release()
          }
        }) as typeof pauseConversationTurnTimeout,
      }
    },
  }
}
