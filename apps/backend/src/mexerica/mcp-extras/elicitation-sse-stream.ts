import { fail, ok, toolResult } from '@/lib/mcp/protocol-rpc'
import { isRecord } from '@/mexerica/is-record'
import { checkedMcpFailure } from '@/mexerica/mcp-call-diagnostic'
import { answersCall, cutCallReply } from '@/mexerica/mcp-cut-reply'

import {
  extractUrlElicitationsFrom32042,
  presentSequentialUrlElicitations,
} from './elicitation-sse'

import type { ElicitationStore } from './elicitation-store'
import type { invalidateMcpPromptsCache } from './prompts-client'
import type { pauseConversationTurnTimeout } from './turn-timeout-pause'
import type { AgentRef } from '@/lib/agents/identity'
import type { McpProxyFetch } from '@/lib/mcp/proxy'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const MAX_CALL_REPLY_BYTES = 4 * 1024 * 1024
const MAX_ELICITATIONS_PER_STREAM = 5
const EVENT_END = /\r?\n\r?\n/u

export type SseInterceptContext = {
  upstream: Response
  callId: string | number | undefined
  toolName?: string
  server: Pick<TeamMcpServer, '_id' | 'name' | 'url'>
  teamId: string
  agent: AgentRef
  requestHeaders: Headers
  locale: string
  signal: AbortSignal
  fetchUpstream: McpProxyFetch
  store: ElicitationStore
  isInteractiveHumanTurn: (agent: AgentRef, teamId: string) => Promise<boolean>
  pauseTurn: typeof pauseConversationTurnTimeout
  invalidatePrompts: typeof invalidateMcpPromptsCache
  keepAliveMs: number
  onElicitationCreate: (
    msg: Record<string, unknown>,
    ctx: SseInterceptContext,
    enqueueRaw: (text: string) => void,
  ) => Promise<void>
}

export function buildPostBackHeaders(requestHeaders: Headers, upstream: Response): Headers {
  const headers = new Headers(requestHeaders)
  const upstreamSession = upstream.headers.get('mcp-session-id')

  if (upstreamSession) headers.set('mcp-session-id', upstreamSession)
  headers.set('content-type', 'application/json')
  headers.set('accept', 'application/json, text/event-stream')

  return headers
}

export async function postUpstreamRpc(
  fetchUpstream: McpProxyFetch,
  url: string,
  headers: Headers,
  payload: unknown,
): Promise<void> {
  try {
    const res = await fetchUpstream(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    })

    await res.body?.cancel().catch(() => undefined)
  } catch {
    // Best-effort upstream JSON-RPC delivery; caller timeout handles unresponsive servers.
  }
}

function isWholeEvent(event: string): boolean {
  const data = event
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5))
    .join('\n')

  try {
    JSON.parse(data)

    return true
  } catch {
    return !event.trim()
  }
}

export function buildElicitationSseStream(ctx: SseInterceptContext): ReadableStream<Uint8Array> {
  const upstreamBody = ctx.upstream.body!
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const inFlight = new Set<Promise<void>>()
  let elicitationCount = 0
  let answered = false
  // A server that numbers its events may close early for the client to come back for the rest.
  let resumable = false

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueueRaw = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          // Stream closed by downstream consumer.
        }
      }
      const failFrame = () => {
        if (ctx.callId === undefined) return
        answered = true
        enqueueRaw(
          `data: ${JSON.stringify(checkedMcpFailure(ctx.callId, ctx.server, ctx.locale, ctx.upstream.status))}\n\n`,
        )
      }
      // The connection ended and the call's answer never arrived whole.
      const cutFrame = () => {
        if (ctx.callId === undefined || answered) return
        const app = { appName: ctx.server.name, connectionId: ctx.server._id.toHexString() }

        enqueueRaw(`data: ${JSON.stringify(cutCallReply(ctx.callId, app, ctx.locale))}\n\n`)
      }
      const handleEvent = async (event: string) => {
        if (encoder.encode(event).byteLength > MAX_CALL_REPLY_BYTES) {
          failFrame()

          return
        }
        const lines = event.split(/\r?\n/u)

        resumable ||= lines.some((line) => line.startsWith('id:'))
        const data = lines
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).replace(/^ /u, ''))
          .join('\n')

        if (!data || data === '[DONE]') {
          enqueueRaw(`${event}\n\n`)

          return
        }
        let parsed: unknown

        try {
          parsed = JSON.parse(data)
        } catch {
          if (ctx.callId !== undefined) failFrame()
          else enqueueRaw(`${event}\n\n`)

          return
        }
        if (!isRecord(parsed)) {
          enqueueRaw(`${event}\n\n`)

          return
        }
        if (parsed.method === 'notifications/prompts/list_changed') {
          ctx.invalidatePrompts(ctx.teamId, ctx.server._id.toHexString())
          enqueueRaw(`${event}\n\n`)

          return
        }
        if (parsed.method === 'notifications/elicitation/complete') {
          const remoteId = isRecord(parsed.params) ? parsed.params.elicitationId : undefined

          if (typeof remoteId === 'string' && remoteId) {
            await ctx.store.completeRemote({
              teamId: ctx.teamId,
              sessionId: ctx.agent.sessionId,
              serverId: ctx.server._id.toHexString(),
              remoteElicitationId: remoteId,
            })
          }

          return
        }
        if (parsed.method === 'elicitation/create' && 'id' in parsed) {
          if (elicitationCount >= MAX_ELICITATIONS_PER_STREAM) {
            await postUpstreamRpc(
              ctx.fetchUpstream,
              ctx.server.url,
              buildPostBackHeaders(ctx.requestHeaders, ctx.upstream),
              fail(
                parsed.id as string | number | null,
                -32600,
                'Too many elicitations in one call.',
              ),
            )

            return
          }
          elicitationCount++
          const task = ctx.onElicitationCreate(parsed, ctx, enqueueRaw).finally(() => {
            inFlight.delete(task)
          })

          inFlight.add(task)

          return
        }
        if (ctx.callId !== undefined && parsed.id === ctx.callId) {
          answered ||= answersCall(parsed, ctx.callId)
          const items = extractUrlElicitationsFrom32042(parsed.error)

          if (items.length > 0 && (await ctx.isInteractiveHumanTurn(ctx.agent, ctx.teamId))) {
            const beat = setInterval(() => enqueueRaw(': keep-alive\n\n'), ctx.keepAliveMs)

            try {
              const outcome = await presentSequentialUrlElicitations({
                teamId: ctx.teamId,
                agent: ctx.agent,
                server: ctx.server,
                toolName: ctx.toolName,
                items,
                signal: ctx.signal,
                store: ctx.store,
                pauseTurn: ctx.pauseTurn,
              })
              const payload = ok(ctx.callId, {
                ...toolResult(outcome),
                ...(outcome.elicitationStatus === 'opened' ? {} : { isError: true }),
              })

              enqueueRaw(`data: ${JSON.stringify(payload)}\n\n`)
            } finally {
              clearInterval(beat)
            }

            return
          }
          if (parsed.error || (isRecord(parsed.result) && parsed.result.isError === true)) {
            failFrame()

            return
          }
        }
        enqueueRaw(`${event}\n\n`)
      }

      const reader = upstreamBody.getReader()
      let pending = ''

      try {
        for (;;) {
          const { done, value } = await reader.read()

          if (done) break
          pending += decoder.decode(value, { stream: true })
          for (;;) {
            const next = EVENT_END.exec(pending)

            if (!next) break
            const event = pending.slice(0, next.index)

            pending = pending.slice(next.index + next[0].length)
            await handleEvent(event)
          }
          if (pending.length > MAX_CALL_REPLY_BYTES) {
            failFrame()
            await reader.cancel().catch(() => undefined)
            pending = ''
            break
          }
        }
        pending += decoder.decode()
        // A last event with no blank line after it counts only if it is whole JSON.
        const whole = ctx.callId === undefined || isWholeEvent(pending)

        if (pending.trim() && whole) await handleEvent(pending)
        await Promise.allSettled([...inFlight])
        if (!whole || !resumable) cutFrame()
        controller.close()
      } catch {
        await Promise.allSettled([...inFlight])
        cutFrame()
        controller.close()
      }
    },
    cancel() {
      void upstreamBody.cancel().catch(() => undefined)
    },
  })
}
