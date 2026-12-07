import { randomUUID } from 'node:crypto'

import {
  costOf,
  gatewayPayload,
  nextUtcMidnight,
  overDailySpend,
  reservationFor,
  utcDay,
} from './ai-gateway-budget'
import { aiErrorResponse, errorBody, upstreamError } from './ai-gateway-errors'
import { scrubCompletion, sseParser } from './ai-gateway-response'

import type { SseEvent } from './ai-gateway-response'
import type { MexericaAiRoute, mexericaAiGatewayConfig } from '@/config/mexerica-ai-gateway'

/*
 * IA do Mexerica: one Chat Completions request forwarded to the Cloudflare AI Gateway. Who asked
 * comes from the signed-in caller, never from the request; the gateway's token and every trace of
 * the model or provider that answered stay on this side; only usage numbers are kept.
 */
export type AiGatewaySettings = ReturnType<typeof mexericaAiGatewayConfig>
export type AiCaller = { userId: string; teamId: string | null; plan: string }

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

const tokens = (usage: Json | undefined, key: string) => {
  const value = usage?.[key]

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store',
}
const FAILED = 502

export type ForwardInput = {
  settings: AiGatewaySettings
  store: AiGatewayStore
  caller: AiCaller
  body: unknown
  signal?: AbortSignal
  fetch?: typeof fetch
  now?: () => Date
}

/** Forwards one Chat Completions request and returns the response its caller may see. */
export async function forwardChatCompletion(input: ForwardInput): Promise<Response> {
  const { settings, store, caller } = input
  const now = input.now ?? (() => new Date())

  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    return aiErrorResponse('badRequest')
  }
  const request = input.body as Json
  const route: MexericaAiRoute | undefined = settings.routes.find((r) => r.id === request.model)

  if (!route) return aiErrorResponse('unknownModel')
  const started = now()
  const id = `mexerica-${randomUUID()}`
  const day = utcDay(started)
  const reset = { 'x-mexerica-ai-reset': nextUtcMidnight(started).toISOString() }

  const payload = gatewayPayload(request, route, settings.maxOutputTokens)
  const sentBody = JSON.stringify(payload)
  const reservation = reservationFor(settings, caller.userId, day, sentBody, payload)

  if (reservation.tokens > settings.dailyTokensPerPerson || reservation.usd > settings.dailyUsd) {
    return aiErrorResponse('tooLarge')
  }
  if (await overDailySpend(settings, store, day)) return aiErrorResponse('exhausted', reset)
  const hold = await store.reserve(reservation, {
    requests: settings.dailyRequestsPerPerson,
    tokens: settings.dailyTokensPerPerson,
    usd: settings.dailyUsd,
  })

  if (hold === 'person') return aiErrorResponse('limit', reset)
  if (hold === 'server') {
    // Below the cap, what is held for requests still running may come back: try again soon.
    return (await overDailySpend(settings, store, day))
      ? aiErrorResponse('exhausted', reset)
      : aiErrorResponse('busy')
  }

  const metadata: Record<string, string> = { user_id: caller.userId, plan: caller.plan }

  if (caller.teamId) metadata.team_id = caller.teamId

  let usage: Json | undefined
  let recorded = false
  const record = async (status: number) => {
    if (recorded) return
    recorded = true
    const promptTokens = tokens(usage, 'prompt_tokens')
    const completionTokens = tokens(usage, 'completion_tokens')
    const totalTokens = tokens(usage, 'total_tokens') || promptTokens + completionTokens
    const usageKnown = totalTokens > 0
    const used = usageKnown
      ? { promptTokens, completionTokens, totalTokens }
      : {
          promptTokens: reservation.inputTokens,
          completionTokens: reservation.outputTokens,
          totalTokens: reservation.tokens,
        }

    await store
      .record(
        {
          requestId: id,
          userId: caller.userId,
          teamId: caller.teamId,
          plan: caller.plan,
          route: route.id,
          status,
          ...used,
          costUsd: costOf(settings, used.promptTokens, used.completionTokens),
          usageKnown,
          createdAt: started,
        },
        reservation,
      )
      .catch(() => undefined)
  }
  const failed = async () => {
    await record(FAILED)

    return aiErrorResponse('unavailable')
  }

  let upstream: Response

  try {
    upstream = await (input.fetch ?? fetch)(`${settings.url}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-aig-authorization': `Bearer ${settings.token}`,
        'cf-aig-metadata': JSON.stringify(metadata),
        'cf-aig-collect-log-payload': 'false',
        'cf-aig-skip-cache': 'true',
      },
      redirect: 'error',
      body: sentBody,
      signal: input.signal,
    })
  } catch {
    return failed()
  }

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => undefined)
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

  const reader = upstream.body?.getReader()

  if (!reader) return failed()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  const parser = sseParser()
  let finished = false

  /** The events as the caller sees them; a bad or failed event ends the stream with our error. */
  const relay = (events: SseEvent[]) => {
    const out: string[] = []

    for (const event of events) {
      if (finished) break
      if (event.done) {
        out.push('data: [DONE]')
        finished = true
        continue
      }
      const chunk = 'data' in event ? scrubCompletion(event.data, id, route.id) : null

      if (!chunk) {
        out.push(`data: ${JSON.stringify(errorBody('unavailable'))}`)
        finished = true
        usage = undefined

        return { text: out, failed: true }
      }
      if (chunk.usage) usage = chunk.usage as Json
      out.push(`data: ${JSON.stringify(chunk)}`)
    }

    return { text: out, failed: false }
  }

  const body = new ReadableStream<Uint8Array>({
    // Reads until it has something to pass on: a pull that enqueues nothing is not called again.
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read()
          const events = done
            ? [...parser.take(decoder.decode()), ...parser.end()]
            : parser.take(decoder.decode(value, { stream: true }))
          const { text, failed: bad } = relay(events)

          // A stream cut before [DONE] ends with our error, so the caller never takes it as done.
          if (done && !bad && !finished)
            text.push(`data: ${JSON.stringify(errorBody('unavailable'))}`)
          if (text.length > 0) controller.enqueue(encoder.encode(`${text.join('\n\n')}\n\n`))
          if (bad || finished || done) {
            await record(bad || !finished ? FAILED : upstream.status)
            await reader.cancel().catch(() => undefined)
            controller.close()

            return
          }
          if (text.length > 0) return
        }
      } catch {
        await record(499)
        controller.error(new Error('IA do Mexerica stream ended'))
      }
    },
    async cancel() {
      await reader.cancel().catch(() => undefined)
      await record(499)
    },
  })

  return new Response(body, { headers: SSE_HEADERS })
}
