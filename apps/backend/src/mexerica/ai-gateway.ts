import { randomUUID } from 'node:crypto'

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
  userId: string
  teamId: string | null
  plan: string
  route: string
  status: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number | null
  createdAt: Date
}

export type AiGatewayStore = {
  /** Counts one request for the person and day; false, and nothing counted, at the limit. */
  reserve: (userId: string, day: string, limit: number) => Promise<boolean>
  record: (usage: AiUsage) => Promise<void>
}

type Json = Record<string, unknown>

/** Fields a client could use to name someone else, or to change what the gateway keeps. */
const CLIENT_ONLY = ['user', 'safety_identifier', 'metadata', 'store']
const USAGE_FIELDS = [
  'prompt_tokens',
  'completion_tokens',
  'total_tokens',
  'prompt_tokens_details',
  'completion_tokens_details',
]

const errors = {
  limit: [429, 'mexerica_ai_limit', 'You have used today’s IA do Mexerica requests.'],
  busy: [429, 'mexerica_ai_busy', 'IA do Mexerica is busy. Try again in a moment.'],
  badRequest: [400, 'mexerica_ai_bad_request', 'IA do Mexerica could not handle this request.'],
  unknownModel: [400, 'mexerica_ai_unknown_model', 'Choose an IA do Mexerica model.'],
  unavailable: [502, 'mexerica_ai_unavailable', 'IA do Mexerica is unavailable right now.'],
} as const

type ErrorKind = keyof typeof errors

const errorBody = (kind: ErrorKind) => ({
  error: { message: errors[kind][2], type: 'mexerica_ai_error', code: errors[kind][1] },
})

export function aiErrorResponse(kind: ErrorKind, extra: Record<string, string> = {}): Response {
  return Response.json(errorBody(kind), {
    status: errors[kind][0],
    headers: { 'cache-control': 'no-store', ...extra },
  })
}

const utcDay = (now: Date) => now.toISOString().slice(0, 10)

function nextUtcMidnight(now: Date) {
  const next = new Date(now)

  next.setUTCHours(24, 0, 0, 0)

  return next
}

function upstreamError(status: number): ErrorKind {
  if (status === 429) return 'busy'
  if (status === 400 || status === 413 || status === 422) return 'badRequest'

  return 'unavailable'
}

const tokens = (usage: Json | undefined, key: string) => {
  const value = usage?.[key]

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** The response's own fields, with ours in place of anything naming the model or provider. */
function scrub(chunk: Json, id: string, model: string): Json {
  const out: Json = { id, object: chunk.object, created: chunk.created, model }

  if ('choices' in chunk) out.choices = chunk.choices
  if (chunk.usage && typeof chunk.usage === 'object') {
    const usage = chunk.usage as Json

    out.usage = Object.fromEntries(USAGE_FIELDS.filter((k) => k in usage).map((k) => [k, usage[k]]))
  }
  if (chunk.error) out.error = errorBody('unavailable').error

  return out
}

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

  if (!(await store.reserve(caller.userId, utcDay(started), settings.dailyRequestsPerPerson))) {
    return aiErrorResponse('limit', {
      'x-mexerica-ai-reset': nextUtcMidnight(started).toISOString(),
    })
  }

  const stream = request.stream === true
  const payload: Json = { ...request, model: route.route }

  for (const key of CLIENT_ONLY) delete payload[key]
  if (stream) {
    const options =
      request.stream_options && typeof request.stream_options === 'object'
        ? (request.stream_options as Json)
        : {}

    payload.stream_options = { ...options, include_usage: true }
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
    const price = settings.estimate

    await store
      .record({
        userId: caller.userId,
        teamId: caller.teamId,
        plan: caller.plan,
        route: route.id,
        status,
        promptTokens,
        completionTokens,
        totalTokens: tokens(usage, 'total_tokens') || promptTokens + completionTokens,
        costUsd: price
          ? (promptTokens * price.input + completionTokens * price.output) / 1_000_000
          : null,
        createdAt: started,
      })
      .catch(() => undefined)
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
      },
      body: JSON.stringify(payload),
      signal: input.signal,
    })
  } catch {
    await record(502)

    return aiErrorResponse('unavailable')
  }

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => undefined)
    await record(upstream.status)

    return aiErrorResponse(upstreamError(upstream.status))
  }

  const id = `mexerica-${randomUUID()}`

  if (!stream) {
    let json: Json

    try {
      json = (await upstream.json()) as Json
    } catch {
      await record(502)

      return aiErrorResponse('unavailable')
    }
    usage = json.usage as Json | undefined
    await record(upstream.status)

    return Response.json(scrub(json, id, route.id), { headers: { 'cache-control': 'no-store' } })
  }

  const reader = upstream.body?.getReader()

  if (!reader) {
    await record(502)

    return aiErrorResponse('unavailable')
  }
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''

  // Only data lines and the blank lines between events go on; comments, ids and event names stop here.
  const line = (raw: string): string | null => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw

    if (text === '') return ''
    if (!text.startsWith('data:')) return null
    const data = text.slice(5).trim()

    if (data === '[DONE]') return 'data: [DONE]'
    try {
      const chunk = JSON.parse(data) as Json

      if (chunk.usage && typeof chunk.usage === 'object') usage = chunk.usage as Json

      return `data: ${JSON.stringify(scrub(chunk, id, route.id))}`
    } catch {
      return null
    }
  }

  const body = new ReadableStream<Uint8Array>({
    // Reads until it has something to pass on: a pull that enqueues nothing is not called again.
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read()

          if (done) {
            buffer += decoder.decode()
            const last = buffer ? line(buffer) : null

            if (last) controller.enqueue(encoder.encode(`${last}\n\n`))
            await record(upstream.status)
            controller.close()

            return
          }
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')

          buffer = lines.pop() ?? ''
          const out = lines.map(line).filter((l): l is string => l !== null)

          if (out.length > 0) {
            controller.enqueue(encoder.encode(`${out.join('\n')}\n`))

            return
          }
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

  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}
