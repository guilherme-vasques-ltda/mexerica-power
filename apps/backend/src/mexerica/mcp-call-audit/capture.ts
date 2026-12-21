import { AppError } from '@/lib/errors'
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'
import { pauseConversationTurnTimeout } from '@/mexerica/mcp-extras/turn-timeout-pause'

import { mcpCallAuditActive } from './capabilities'
import { deferAudit, safely } from './measure'
import { EXTERNAL_TOOL } from './record'
import { recordMcpCall } from './store'

import type { ProxyElicitationDeps } from '@/mexerica/mcp-extras/proxy-elicitation'
import type { McpCallErrorClass, McpCallRecord, McpCallStatus } from './record'

const MAX_OBSERVED_BYTES = 4 * 1024 * 1024
const encoder = new TextEncoder()

export type McpCallSubject = Pick<McpCallRecord, 'teamId' | 'sessionId' | 'serverKind' | 'serverId'>

export type McpCallDeps = {
  record?: (input: unknown) => Promise<unknown>
  now?: () => number
  enabled?: boolean
}

type Parsed = { id: string | number; toolName: string; argCount?: number; argBytes?: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function argumentsOf(params: Record<string, unknown>) {
  const args = params.arguments

  if (args === undefined) return { argCount: 0, argBytes: 0 }
  if (!isRecord(args)) return {}

  return {
    argCount: Object.keys(args).length,
    argBytes: encoder.encode(JSON.stringify(args)).length,
  }
}

/** The one `tools/call` a request carries: its id, tool name and measured argument size. */
export function parseToolsCall(body: Uint8Array | undefined): Parsed | undefined {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return
  const message = parsed.messages[0]

  if (!isRecord(message) || message.jsonrpc !== '2.0' || message.method !== 'tools/call') return
  const id = message.id
  const params = isRecord(message.params) ? message.params : undefined

  if (typeof id !== 'string' && !(typeof id === 'number' && Number.isSafeInteger(id))) return
  if (typeof params?.name !== 'string') return

  return { id, toolName: params.name, ...argumentsOf(params) }
}

export function rpcErrorClass(code: unknown): McpCallErrorClass {
  if (code === -32600 || code === -32700) return 'rpc-invalid'
  if (code === -32601) return 'rpc-method'
  if (code === -32602) return 'rpc-params'
  if (code === -32603) return 'rpc-internal'

  return 'rpc-other'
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
  resultCount?: number
  resultBytes?: number
}

function outcomeOf(message: Record<string, unknown>): Outcome {
  if (isRecord(message.error))
    return { status: 'tool-error', errorClass: rpcErrorClass(message.error.code) }
  const result = message.result

  if (!isRecord(result)) return { status: 'failed', errorClass: 'unreadable' }
  const measuredResult = {
    resultBytes: encoder.encode(JSON.stringify(result)).length,
    ...(Array.isArray(result.content) ? { resultCount: result.content.length } : {}),
  }

  return result.isError === true
    ? { status: 'tool-error', errorClass: 'tool-reported', ...measuredResult }
    : { status: 'ok', ...measuredResult }
}

function eventData(event: string): string {
  return event
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')
}

/** What the call's own JSON-RPC reply says, found in a JSON body or an event stream. */
export function readOutcome(
  text: string,
  id: string | number,
  stream: boolean,
): Outcome | undefined {
  const payloads = stream ? text.split(/\r?\n\r?\n/u).map(eventData) : [text]

  for (const payload of payloads) {
    if (!payload || payload === '[DONE]') continue
    try {
      const message: unknown = JSON.parse(payload)

      if (isRecord(message) && message.id === id && ('result' in message || 'error' in message))
        return outcomeOf(message)
    } catch {
      continue
    }
  }
}

export type ExternalCall = {
  /** Runs the forward, measuring it, and records a failure raised before a reply exists. */
  around(signal: AbortSignal, send: () => Promise<Response>): Promise<Response>
  /** The approval-wait hook wrapped so the person's answer time is left out of the duration. */
  elicitation(deps: ProxyElicitationDeps | undefined): ProxyElicitationDeps
  fail(error: unknown, clientAborted?: boolean): void
  observe(response: Response): Response
}

/**
 * Observes one `tools/call` going to a team's own MCP server. Returns undefined for anything
 * else, or when the audit is off, so the proxy runs as before. Holds only counts, sizes, a
 * status and an enumerated class: the body is read to find the call's own reply and dropped.
 */
export function externalCall(
  body: Uint8Array | undefined,
  teamId: string,
  sessionId: string,
  server: { _id: { toHexString(): string } },
  deps: McpCallDeps = {},
): ExternalCall | undefined {
  if (!(deps.enabled ?? mcpCallAuditActive())) return
  const subject: McpCallSubject = {
    teamId,
    sessionId,
    serverKind: 'external',
    serverId: server._id.toHexString(),
  }
  const call = safely(() => parseToolsCall(body))

  if (!call) return
  const now = () => safely(deps.now ?? (() => performance.now())) ?? 0
  const record = deps.record ?? ((input: unknown) => recordMcpCall(input))
  const startedAt = new Date()
  let t0 = 0
  let started = false
  let waited = 0
  let done = false
  const finish = (outcome: Outcome | (() => Outcome), measuredDuration: boolean) => {
    if (done) return
    done = true
    safely(() => {
      const durationMs = measuredDuration ? Math.max(0, now() - t0 - waited) : undefined

      deferAudit(() => {
        const resolved = typeof outcome === 'function' ? outcome() : outcome

        return record({
          ...subject,
          toolName: EXTERNAL_TOOL,
          startedAt,
          argCount: call.argCount,
          argBytes: call.argBytes,
          ...(durationMs === undefined ? {} : { durationMs }),
          ...resolved,
        })
      })
    })
  }

  return {
    async around(signal, send) {
      t0 = now()
      started = true
      try {
        return this.observe(await send())
      } catch (error) {
        this.fail(error, signal.aborted)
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
    fail(error, clientAborted) {
      finish({ status: 'failed', errorClass: failureClass(error, clientAborted) }, started)
    },
    observe(response) {
      if (!response.ok || !response.body) {
        if (!response.ok)
          finish({ status: 'failed', errorClass: httpErrorClass(response.status) }, true)
        else finish({ status: 'failed', errorClass: 'unreadable' }, true)

        return response
      }
      const stream =
        response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream') === true
      const chunks: Uint8Array[] = []
      let size = 0
      let truncated = false

      const settle = () =>
        finish(() => {
          if (truncated) return { status: 'failed', errorClass: 'unreadable' }
          const merged = new Uint8Array(size)
          let offset = 0

          for (const chunk of chunks) {
            merged.set(chunk, offset)
            offset += chunk.length
          }

          return (
            readOutcome(new TextDecoder().decode(merged), call.id, stream) ?? {
              status: 'failed',
              errorClass: 'unreadable',
            }
          )
        }, true)
      const reader = response.body.getReader()
      const tap = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done: ended, value } = (await reader.read()) as {
              done: boolean
              value: Uint8Array
            }

            if (ended) {
              settle()
              controller.close()

              return
            }
            size += value.byteLength
            if (size <= MAX_OBSERVED_BYTES) chunks.push(value)
            else truncated = true
            controller.enqueue(value)
          } catch (error) {
            finish({ status: 'failed', errorClass: failureClass(error) }, true)
            controller.error(error)
          }
        },
        async cancel(reason) {
          finish({ status: 'failed', errorClass: 'cancelled' }, true)
          await reader.cancel(reason)
        },
      })

      return new Response(tap, {
        status: response.status,
        headers: response.headers,
      })
    },
  }
}
