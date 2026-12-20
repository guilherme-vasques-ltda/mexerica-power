import { ok, toolResult } from '@/lib/mcp/protocol-rpc'

import { parseElicitationMessage, validateElicitationUrl } from './elicitation-schema'
import { ELICITATION_TTL_MS } from './elicitation-store'
import { pauseConversationTurnTimeout } from './turn-timeout-pause'

import type { ElicitationStore } from './elicitation-store'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { AgentRef } from '@/lib/agents/identity'

export const MAX_URL_ELICITATIONS_32042 = 3
export const DEFAULT_KEEP_ALIVE_MS = 15_000

export type Parsed32042Item = {
  message: string
  url: string
  host: string
  remoteElicitationId?: string
}

export type SequentialUrlOutcome = {
  elicitationStatus: 'opened' | 'declined' | 'cancelled'
  serverName: string
  openedCount: number
  totalCount: number
  guidance: string
}

export type PresentUrlContext = {
  teamId: string
  agent: AgentRef
  server: Pick<TeamMcpServer, '_id' | 'name'>
  toolName?: string
  items: Parsed32042Item[]
  signal: AbortSignal
  store: ElicitationStore
  pauseTurn: typeof pauseConversationTurnTimeout
  ttlMs?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function extractUrlElicitationsFrom32042(errorObj: unknown): Parsed32042Item[] {
  if (!isRecord(errorObj) || errorObj.code !== -32042) return []
  const data = isRecord(errorObj.data) ? errorObj.data : null
  const list = data && Array.isArray(data.elicitations) ? data.elicitations : []
  const valid: Parsed32042Item[] = []

  for (const item of list) {
    if (!isRecord(item)) continue
    if (item.mode !== undefined && item.mode !== 'url') continue
    const message = parseElicitationMessage(item.message)
    const url = validateElicitationUrl(item.url)

    if (!message || !url.ok) continue
    const remoteId =
      typeof item.elicitationId === 'string' && item.elicitationId.trim()
        ? item.elicitationId.trim().slice(0, 200)
        : undefined

    valid.push({
      message,
      url: url.url,
      host: url.host,
      ...(remoteId ? { remoteElicitationId: remoteId } : {}),
    })
    if (valid.length >= MAX_URL_ELICITATIONS_32042) break
  }

  return valid
}

export async function presentSequentialUrlElicitations(
  ctx: PresentUrlContext,
): Promise<SequentialUrlOutcome> {
  const actorUserId = ctx.agent.userId
  const conversationOwnerUserId = ctx.agent.conversationOwnerUserId ?? ctx.agent.userId
  const serverId = ctx.server._id.toHexString()
  let openedCount = 0
  let cancelled = false
  let declined = false

  for (const item of ctx.items) {
    if (ctx.signal.aborted) {
      cancelled = true
      break
    }
    const created = await ctx.store.create({
      teamId: ctx.teamId,
      sessionId: ctx.agent.sessionId,
      actorUserId,
      conversationOwnerUserId,
      serverId,
      serverName: ctx.server.name,
      ...(ctx.toolName ? { toolName: ctx.toolName } : {}),
      mode: 'url',
      message: item.message,
      url: item.url,
      host: item.host,
      ...(item.remoteElicitationId ? { remoteElicitationId: item.remoteElicitationId } : {}),
      ttlMs: ctx.ttlMs ?? ELICITATION_TTL_MS,
    })
    const releasePause = ctx.pauseTurn({
      teamId: ctx.teamId,
      sessionId: ctx.agent.sessionId,
      userId: actorUserId,
      conversationOwnerUserId,
      elicitationId: created._id,
    })
    const deadlineSignal = AbortSignal.any([
      ctx.signal,
      AbortSignal.timeout(ctx.ttlMs ?? ELICITATION_TTL_MS),
    ])

    try {
      const decision = await ctx.store.waitForDecision({
        teamId: ctx.teamId,
        sessionId: ctx.agent.sessionId,
        id: created._id,
        signal: deadlineSignal,
      })

      if (decision.action === 'accept') {
        openedCount++
      } else if (decision.action === 'decline') {
        declined = true
        break
      } else {
        cancelled = true
        break
      }
    } finally {
      releasePause()
    }
  }
  const elicitationStatus = cancelled
    ? 'cancelled'
    : openedCount === ctx.items.length && !declined
      ? 'opened'
      : 'declined'

  return {
    elicitationStatus,
    serverName: ctx.server.name,
    openedCount,
    totalCount: ctx.items.length,
    guidance:
      elicitationStatus === 'opened'
        ? `The user opened and confirmed the external HTTPS link(s) for ${ctx.server.name}. You may retry the tool call now.`
        : `The user did not complete the external URL confirmation for ${ctx.server.name} (${elicitationStatus}). Do not retry without asking the user.`,
  }
}

export function streamJsonWith32042(
  callId: string | number,
  ctx: PresentUrlContext,
  keepAliveMs = DEFAULT_KEEP_ALIVE_MS,
  headers?: Headers,
): Response {
  const responseHeaders = new Headers(headers)

  responseHeaders.set('Content-Type', 'application/json')
  responseHeaders.set('X-Accel-Buffering', 'no')
  const encoder = new TextEncoder()

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const beat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(' '))
        } catch {
          clearInterval(beat)
        }
      }, keepAliveMs)

      void presentSequentialUrlElicitations(ctx)
        .then((outcome) => {
          const payload = ok(callId, {
            ...toolResult(outcome),
            ...(outcome.elicitationStatus === 'opened' ? {} : { isError: true }),
          })

          controller.enqueue(encoder.encode(JSON.stringify(payload)))
          controller.close()
        })
        .catch(() => {
          const payload = ok(callId, {
            ...toolResult({
              elicitationStatus: 'cancelled',
              serverName: ctx.server.name,
              openedCount: 0,
              totalCount: ctx.items.length,
              guidance: 'URL elicitation failed before completion.',
            }),
            isError: true,
          })

          controller.enqueue(encoder.encode(JSON.stringify(payload)))
          controller.close()
        })
        .finally(() => {
          clearInterval(beat)
        })
    },
  })

  return new Response(body, { status: 200, headers: responseHeaders })
}
