import { AppError } from '@/lib/errors'
import { ok, toolResult } from '@/lib/mcp/protocol-rpc'
import { McpListError, readMcpHttpResponse } from '@/lib/mcp/remote-declaration'

import { readUniqueMcpMessages } from './connection-policy-mcp'
import { connectorDiagnostic } from './connector-diagnostics'
import { cutCallReply } from './mcp-cut-reply'
import { outsideOutputBlocks } from './outside-content'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { ConnectorFailureDiagnostic } from './connector-diagnostics'

const MAX_CALL_REPLY_BYTES = 4 * 1024 * 1024
const EVENT_END = /\r?\n\r?\n/u

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
}

export function checkedMcpCallId(body: Uint8Array | undefined): string | number | undefined {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return
  const request = record(parsed.messages[0])
  const id = request?.id

  if (
    request?.jsonrpc === '2.0' &&
    request.method === 'tools/call' &&
    (typeof id === 'string' || (typeof id === 'number' && Number.isSafeInteger(id)))
  )
    return id
}

export function checkedMcpFailure(
  id: string | number,
  server: Pick<TeamMcpServer, '_id' | 'name'>,
  locale: string,
  upstream?: unknown,
) {
  const httpStatus =
    typeof upstream === 'number' && upstream >= 300 && upstream < 600 ? upstream : undefined
  const code = upstream instanceof AppError ? upstream.code : undefined
  let category: ConnectorFailureDiagnostic['category'] | undefined

  if (code === 'outbound_blocked' || code === 'upstream_redirect_blocked')
    category = 'misconfigured'
  else if (code === 'connection_policy_denied') category = 'policy_refusal'
  else if (!httpStatus || httpStatus >= 500 || httpStatus === 408) category = 'outcome_unknown'
  const diagnosis = connectorDiagnostic({
    provider: 'mcp',
    appName: server.name,
    connectionId: server._id.toHexString(),
    locale,
    httpStatus,
    category,
    mayProbe: true,
  })

  return ok(id, { ...toolResult({ connectorDiagnostic: diagnosis }), isError: true })
}

function replacesError(payload: string, id: string | number) {
  const message = record(JSON.parse(payload))

  return message?.id === id && (Boolean(message.error) || record(message.result)?.isError === true)
}

/** The call's own result with the leading data block, or undefined to keep the payload as sent. */
function markedResult(payload: string, id: string | number): string | undefined {
  const blocks = outsideOutputBlocks()
  const message = record(JSON.parse(payload))
  const result = record(message?.result)

  if (blocks.length === 0 || message?.id !== id || !result || result.isError === true) return
  if (!Array.isArray(result.content)) return

  return JSON.stringify({
    ...message,
    result: { ...result, content: [...blocks, ...result.content] },
  })
}

function projectEvents(
  body: ReadableStream<Uint8Array>,
  id: string | number,
  failure: string,
): ReadableStream<Uint8Array> {
  let pending = ''
  const bytes = new TextEncoder()
  const decoder = new TextDecoder()
  const format = (event: string) => {
    const lines = event.split(/\r?\n/u)
    const data = lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /u, ''))
      .join('\n')

    if (!data || data === '[DONE]') return event
    try {
      if (!replacesError(data, id)) {
        const marked = markedResult(data, id)

        return marked === undefined
          ? event
          : [...lines.filter((line) => !line.startsWith('data:')), `data: ${marked}`].join('\n')
      }
    } catch {
      return `data: ${failure}`
    }

    return [...lines.filter((line) => !line.startsWith('data:')), `data: ${failure}`].join('\n')
  }

  function enqueue(event: string, controller: TransformStreamDefaultController<string>) {
    if (bytes.encode(event).byteLength <= MAX_CALL_REPLY_BYTES) {
      controller.enqueue(`${format(event)}\n\n`)

      return true
    }
    controller.enqueue(`data: ${failure}\n\n`)
    controller.terminate()

    return false
  }

  return body
    .pipeThrough(
      new TransformStream<Uint8Array, string>({
        transform(chunk, controller) {
          pending += decoder.decode(chunk, { stream: true })
          for (;;) {
            const next = EVENT_END.exec(pending)

            if (!next) break
            const event = pending.slice(0, next.index)

            pending = pending.slice(next.index + next[0].length)
            if (!enqueue(event, controller)) return
          }
          if (pending.length > MAX_CALL_REPLY_BYTES) {
            controller.enqueue(`data: ${failure}\n\n`)
            controller.terminate()
          }
        },
        flush(controller) {
          pending += decoder.decode()
          if (pending) enqueue(pending, controller)
        },
      }),
    )
    .pipeThrough(new TextEncoderStream())
}

/** A JSON reply that could not be read whole: cut, unless it was only too large to accept. */
export function unreadMcpReply(
  id: string | number,
  server: Pick<TeamMcpServer, '_id' | 'name'>,
  locale: string,
  status: number,
  error: unknown,
) {
  if (error instanceof McpListError) return checkedMcpFailure(id, server, locale, status)

  return cutCallReply(id, { appName: server.name, connectionId: server._id.toHexString() }, locale)
}

export async function checkedMcpReply(
  response: Response,
  id: string | number,
  server: Pick<TeamMcpServer, '_id' | 'name'>,
  locale: string,
) {
  const failure = () => checkedMcpFailure(id, server, locale, response.status)

  if (response.ok) {
    const type = response.headers.get('Content-Type')?.toLowerCase()
    const headers = response.headers

    if (type?.includes('text/event-stream') && response.body) {
      const body = projectEvents(response.body, id, JSON.stringify(failure()))

      return new Response(body, { status: response.status, headers })
    }
    if (type?.includes('application/json')) {
      try {
        const { text } = await readMcpHttpResponse(response, MAX_CALL_REPLY_BYTES)

        JSON.parse(text)
        if (!replacesError(text, id))
          return new Response(markedResult(text, id) ?? text, { status: response.status, headers })
      } catch (error) {
        return Response.json(unreadMcpReply(id, server, locale, response.status, error))
      }
    }
  }
  await response.body?.cancel().catch(() => undefined)

  return Response.json(failure())
}
