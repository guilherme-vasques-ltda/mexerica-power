import { randomUUID } from 'node:crypto'

import {
  boundedInput,
  canHostTools,
  gatewayPayload,
  nextUtcMidnight,
  overDailySpend,
  reservationFor,
  toolKind,
  utcDay,
} from './ai-gateway-budget'
import { aiErrorResponse, upstreamError } from './ai-gateway-errors'
import { gatewayRequestWithRetry } from './ai-gateway-request'
import { scrubCompletion, streamGatewayResponse } from './ai-gateway-response'
import { chatSettlement, refuseChatCompletion } from './ai-gateway-settlement'
import { stabilizeGatewayPayload } from './cache-prefix'
import { prepareChatPayload } from './context-budget'
import { allowedReads } from './lookup-menu'

import type { GatewayRetryOptions } from './ai-gateway-request'
import type { MexericaAiRoute, mexericaAiGatewayConfig } from '@/config/mexerica-ai-gateway'

/*
 * IA do Mexerica: one Chat Completions request forwarded to the Cloudflare AI Gateway. Who asked
 * comes from the signed-in caller, never from the request; the gateway's token and every trace of
 * the model or provider that answered stay on this side; only usage numbers are kept.
 */
export type AiGatewaySettings = ReturnType<typeof mexericaAiGatewayConfig>
export type AiCaller = {
  userId: string
  teamId: string | null
  plan: string
  /** Who asked, when known: the payer may be a Bot's owner. */
  actorUserId?: string
  /** The Bot's conversation, when a Bot asked. */
  botId?: string
}

/** What the usage record keeps: numbers about a request, never its content. */
export type AiUsage = {
  /** One per request, also the answer's id: the key a credit debit takes so it counts once. */
  requestId: string
  userId: string
  teamId: string | null
  plan: string
  route: string
  status: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number | null
  /** False when the answer never said what it used: the numbers are then the reserved most. */
  usageKnown: boolean
  /** Pre-stream retries performed before upstream answered or failed; omitted when zero. */
  retries?: number
  createdAt: Date
}

/** The most one request may use, held against the day's limits before it is sent. */
export type AiReservation = {
  userId: string
  day: string
  inputTokens: number
  outputTokens: number
  tokens: number
  usd: number
}

export type AiHold = 'held' | 'person' | 'server'

/** Per person: requests and tokens. For the whole server: estimated USD. */
export type AiDailyLimits = { requests: number; tokens: number; usd: number }

export type AiGatewayStore = {
  /**
   * Holds the reservation against the person's requests and tokens and the server's USD, in one
   * atomic step each. Nothing is held when either would pass its limit: it says whose.
   */
  reserve: (reservation: AiReservation, limits: AiDailyLimits) => Promise<AiHold>
  /** The estimated USD the whole server spent or holds that day. */
  spentUsd: (day: string) => Promise<number>
  /**
   * Keeps the usage record and replaces the reservation with what it used, once per request id.
   * Every request ends here exactly once, with who pays, the team, the model and the tokens in
   * and out: the one point where a credit debit plugs in.
   */
  record: (usage: AiUsage, reservation: AiReservation) => Promise<void>
}
type Json = Record<string, unknown>

const FAILED = 502

async function holdChatReservation(options: {
  settings: AiGatewaySettings
  store: AiGatewayStore
  caller: AiCaller
  day: string
  reset: Record<string, string>
  sentBody: string
  payload: Json
  hosted: boolean
  stats: ReturnType<typeof prepareChatPayload>['stats']
}): Promise<AiReservation | Response> {
  const { settings, store, caller, day, reset, sentBody, payload, hosted, stats } = options
  const reservation = reservationFor(settings, caller.userId, day, sentBody, payload, hosted)

  if (reservation.tokens > settings.dailyTokensPerPerson || reservation.usd > settings.dailyUsd) {
    return refuseChatCompletion(stats, 'too_large')
  }
  if (await overDailySpend(settings, store, day)) {
    return refuseChatCompletion(stats, 'exhausted', reset)
  }
  const hold = await store.reserve(reservation, {
    requests: settings.dailyRequestsPerPerson,
    tokens: settings.dailyTokensPerPerson,
    usd: settings.dailyUsd,
  })

  if (hold === 'person') return refuseChatCompletion(stats, 'limit', reset)
  if (hold === 'server') {
    return (await overDailySpend(settings, store, day))
      ? refuseChatCompletion(stats, 'exhausted', reset)
      : refuseChatCompletion(stats, 'busy')
  }

  return reservation
}

export type ForwardInput = {
  settings: AiGatewaySettings
  store: AiGatewayStore
  caller: AiCaller
  body: unknown
  signal?: AbortSignal
  effort?: string
  /** On an OpenRouter route, only providers that do not keep the request may answer it. */
  zeroRetention?: boolean
  fetch?: typeof fetch
  /** Keeps the request in the usage record; it never throws. */
  meter?: (usage: AiUsage, caller: AiCaller) => Promise<void>
  /** Pre-stream retry timing overrides, mainly for fast deterministic tests. */
  retry?: GatewayRetryOptions
}

/** Forwards one Chat Completions request and returns the response its caller may see. */
export async function forwardChatCompletion(input: ForwardInput): Promise<Response> {
  const { settings, store, caller } = input

  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    return aiErrorResponse('badRequest')
  }
  const request = input.body as Json
  const route: MexericaAiRoute | undefined = settings.routes.find((r) => r.id === request.model)

  if (!route) return aiErrorResponse('unknownModel')
  if (!boundedInput(request, route.images)) return aiErrorResponse('badRequest')

  // A tool the provider runs inside the request can spend beyond this request's own tokens: it
  // goes only where the server allows it for this route, held at the worst case, and a malformed
  // tool list is refused. Client-executed functions stay within the estimate as before.
  const kind = toolKind(request)

  if (kind === 'invalid') return aiErrorResponse('badRequest')
  const hosted = kind === 'hosted'
  const hostedTools = hosted && canHostTools(settings)

  if (hosted && !hostedTools) return aiErrorResponse('badRequest')
  const started = new Date()
  const id = `mexerica-${randomUUID()}`
  const day = utcDay(started)
  const reset = { 'x-mexerica-ai-reset': nextUtcMidnight(started).toISOString() }

  const zeroRetention = input.zeroRetention && route.route.startsWith('openrouter/')
  const { payload: stabilizedPayload, stats: prefixStats } = stabilizeGatewayPayload(
    {
      ...gatewayPayload(request, route, settings.maxOutputTokens, hostedTools, input.effort),
      ...(zeroRetention ? { provider: { zdr: true } } : {}),
    },
    { enabled: settings.stablePrefix, hosted },
  )
  const {
    payload,
    body: sentBody,
    stats,
  } = prepareChatPayload(
    settings.l2Prune && !hosted ? allowedReads(stabilizedPayload) : stabilizedPayload,
    {
      enabled: settings.l2Prune,
      hosted,
    },
  )
  const held = await holdChatReservation({
    settings,
    store,
    caller,
    day,
    reset,
    sentBody,
    payload,
    hosted,
    stats,
  })

  if (held instanceof Response) return held
  const reservation = held

  const metadata: Record<string, string> = { user_id: caller.userId, plan: caller.plan }

  if (caller.teamId) metadata.team_id = caller.teamId

  let responded = false
  let retries = 0
  let usage: Json | undefined
  const settle = chatSettlement({
    input,
    reservation,
    route: route.id,
    started,
    id,
    hosted,
    stats,
    prefixStats,
  })
  const record = (status: number) => settle(status, usage, responded, retries)
  const failed = async () => {
    await record(FAILED)

    return aiErrorResponse('unavailable')
  }

  let upstream: Response

  try {
    upstream = await gatewayRequestWithRetry(
      `${settings.url}/chat/completions`,
      settings.token,
      sentBody,
      {
        metadata,
        signal: input.signal,
        fetch: input.fetch,
        requestId: id,
        retry: input.retry,
        onRetry: () => {
          retries++
        },
      },
    )
    responded = true
  } catch {
    return failed()
  }

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {})
    await record(upstream.status)

    return aiErrorResponse(upstreamError(upstream.status))
  }

  const streamed = (upstream.headers.get('content-type') ?? '').includes('text/event-stream')

  if (request.stream !== true || !streamed) {
    const json: unknown = await upstream.json().catch(() => null)
    const answer = request.stream === true ? null : scrubCompletion(json, id, route.id)

    if (!answer) return failed()
    usage = answer.usage as Json | undefined
    await record(upstream.status)

    return Response.json(answer, { headers: { 'cache-control': 'no-store' } })
  }

  const response = streamGatewayResponse({
    upstream,
    id,
    routeId: route.id,
    record: (status, streamUsage) => settle(status, streamUsage, responded, retries),
  })

  return response ?? failed()
}
