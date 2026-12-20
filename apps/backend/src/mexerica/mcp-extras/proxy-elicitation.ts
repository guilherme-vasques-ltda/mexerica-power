import { agentConversations } from '@/lib/agent/db'
import { readMcpHttpResponse } from '@/lib/mcp/remote-declaration'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'
import { checkedMcpFailure, checkedMcpReply } from '@/mexerica/mcp-call-diagnostic'

import {
  DEFAULT_KEEP_ALIVE_MS,
  extractUrlElicitationsFrom32042,
  streamJsonWith32042,
} from './elicitation-sse'
import { handleElicitationCreate } from './elicitation-sse-create'
import { buildElicitationSseStream } from './elicitation-sse-stream'
import { ELICITATION_TTL_MS, defaultElicitationStore } from './elicitation-store'
import { invalidateMcpPromptsCache } from './prompts-client'
import { pauseConversationTurnTimeout } from './turn-timeout-pause'

import type { ElicitationStore } from './elicitation-store'
import type { AgentRef } from '@/lib/agents/identity'
import type { McpProxyFetch } from '@/lib/mcp/proxy'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const MAX_CALL_REPLY_BYTES = 4 * 1024 * 1024

export type ProxyElicitationDeps = {
  store?: ElicitationStore
  isInteractiveHumanTurn?: (agent: AgentRef, teamId: string) => Promise<boolean>
  pauseTurn?: typeof pauseConversationTurnTimeout
  invalidatePrompts?: typeof invalidateMcpPromptsCache
  keepAliveMs?: number
  elicitationTtlMs?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function defaultIsInteractiveHumanTurn(
  agent: AgentRef,
  teamId: string,
): Promise<boolean> {
  const owner = agent.conversationOwnerUserId ?? agent.userId
  const conv = await agentConversations().findOne(
    { sessionId: agent.sessionId, userId: owner, teamId },
    { projection: { kind: 1, claudeCodePreviewContext: 1 } },
  )

  if (!conv || conv.kind === 'channel') return false
  const ctx = conv.claudeCodePreviewContext

  return Boolean(
    ctx?.activeTurnKey && ctx.activeTurnOrigin === 'user' && ctx.activeTurnHuman === true,
  )
}

export function extractMcpToolName(body: Uint8Array | undefined): string | undefined {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return undefined
  const msg = isRecord(parsed.messages[0]) ? parsed.messages[0] : undefined
  const params = isRecord(msg?.params) ? msg.params : undefined

  return typeof params?.name === 'string' && params.name ? params.name : undefined
}

export async function negotiateInitializeBody(opts: {
  body: Uint8Array | undefined
  boundaryKind: 'legacy' | 'query' | 'blocked'
  ordinaryForward: boolean
  agent: AgentRef
  teamId: string
  isInteractiveHumanTurn?: (agent: AgentRef, teamId: string) => Promise<boolean>
}): Promise<Uint8Array | undefined> {
  if (!opts.body || opts.boundaryKind !== 'legacy' || opts.ordinaryForward) return opts.body
  const parsed = readUniqueMcpMessages(opts.body)

  if (!parsed || parsed.batch) return opts.body
  const msg = isRecord(parsed.messages[0]) ? parsed.messages[0] : undefined

  if (!msg || msg.jsonrpc !== '2.0' || msg.method !== 'initialize' || !('id' in msg)) {
    return opts.body
  }
  const checkHuman = opts.isInteractiveHumanTurn ?? defaultIsInteractiveHumanTurn

  if (!(await checkHuman(opts.agent, opts.teamId))) return opts.body
  const params = isRecord(msg.params) ? { ...msg.params } : {}
  const caps = isRecord(params.capabilities) ? { ...params.capabilities } : {}

  caps.elicitation = { form: {}, url: {} }
  params.capabilities = caps
  if (typeof params.protocolVersion !== 'string' || params.protocolVersion < '2025-11-25') {
    params.protocolVersion = '2025-11-25'
  }

  return new TextEncoder().encode(JSON.stringify({ ...msg, params }))
}

export async function interceptMcpProxyResponse(opts: {
  upstream: Response
  method: string
  callId: string | number | undefined
  toolName?: string
  server: Pick<TeamMcpServer, '_id' | 'name' | 'url'>
  teamId: string
  agent: AgentRef
  requestHeaders: Headers
  locale: string
  signal: AbortSignal
  fetchUpstream?: McpProxyFetch
  deps?: ProxyElicitationDeps
}): Promise<Response> {
  const { upstream, method, callId, server, locale } = opts
  const deps = opts.deps ?? {}
  const store = deps.store ?? defaultElicitationStore
  const isHuman = deps.isInteractiveHumanTurn ?? defaultIsInteractiveHumanTurn
  const pauseTurn = deps.pauseTurn ?? pauseConversationTurnTimeout
  const invalidatePrompts = deps.invalidatePrompts ?? invalidateMcpPromptsCache
  const keepAliveMs = deps.keepAliveMs ?? DEFAULT_KEEP_ALIVE_MS
  const elicitationTtlMs = deps.elicitationTtlMs ?? ELICITATION_TTL_MS
  const fetchUpstream = opts.fetchUpstream ?? pinnedFetch

  if (!upstream.ok) {
    return callId !== undefined ? checkedMcpReply(upstream, callId, server, locale) : upstream
  }
  const type = upstream.headers.get('Content-Type')?.toLowerCase() ?? ''

  if (
    type.includes('text/event-stream') &&
    upstream.body &&
    (callId !== undefined || method === 'GET')
  ) {
    const body = buildElicitationSseStream({
      upstream,
      callId,
      toolName: opts.toolName,
      server,
      teamId: opts.teamId,
      agent: opts.agent,
      requestHeaders: opts.requestHeaders,
      locale,
      signal: opts.signal,
      fetchUpstream,
      store,
      isInteractiveHumanTurn: isHuman,
      pauseTurn,
      invalidatePrompts,
      keepAliveMs,
      elicitationTtlMs,
      onElicitationCreate: handleElicitationCreate,
    })
    const headers = new Headers(upstream.headers)

    headers.set('X-Accel-Buffering', 'no')

    return new Response(body, { status: upstream.status, headers })
  }
  if (callId === undefined) return upstream
  if (type.includes('application/json')) {
    try {
      const { text } = await readMcpHttpResponse(upstream, MAX_CALL_REPLY_BYTES)
      const parsed = JSON.parse(text) as unknown

      if (isRecord(parsed) && parsed.id === callId) {
        const items = extractUrlElicitationsFrom32042(parsed.error)

        if (items.length > 0 && (await isHuman(opts.agent, opts.teamId))) {
          return streamJsonWith32042(
            callId,
            {
              teamId: opts.teamId,
              agent: opts.agent,
              server,
              toolName: opts.toolName,
              items,
              signal: opts.signal,
              store,
              pauseTurn,
              ttlMs: elicitationTtlMs,
            },
            keepAliveMs,
            upstream.headers,
          )
        }
      }

      return await checkedMcpReply(
        new Response(text, { status: upstream.status, headers: upstream.headers }),
        callId,
        server,
        locale,
      )
    } catch {
      return Response.json(checkedMcpFailure(callId, server, locale, upstream.status))
    }
  }

  return await checkedMcpReply(upstream, callId, server, locale)
}
