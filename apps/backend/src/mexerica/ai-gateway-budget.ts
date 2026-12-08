import type { AiGatewaySettings, AiGatewayStore, AiReservation } from './ai-gateway'
import type { MexericaAiRoute } from '@/config/mexerica-ai-gateway'

/*
 * What IA do Mexerica may spend on one request, reserved before it is sent: the UTC day it counts
 * on, the payload the gateway gets (with the answer's length held to the server's cap) and the
 * most it can cost. A request whose real usage never arrives keeps that most.
 */

type Json = Record<string, unknown>

/** The only request fields the gateway gets: anything else a client sends is dropped, not forwarded. */
const FORWARDED = [
  'messages',
  'stream',
  'temperature',
  'top_p',
  'stop',
  'presence_penalty',
  'frequency_penalty',
  'seed',
  'tools',
  'tool_choice',
  'parallel_tool_calls',
  'response_format',
  'reasoning_effort',
]

export const utcDay = (now: Date) => now.toISOString().slice(0, 10)

export function nextUtcMidnight(now: Date) {
  const next = new Date(now)

  next.setUTCHours(24, 0, 0, 0)

  return next
}

/** Whether the server's estimated spending for the day, reservations included, reached its cap. */
export async function overDailySpend(
  settings: AiGatewaySettings,
  store: AiGatewayStore,
  day: string,
): Promise<boolean> {
  return (await store.spentUsd(day)) >= settings.dailyUsd
}

/**
 * Whether the request carries only text, so its bytes bound what the model reads: an image, audio
 * or file, inline or by address, could cost more than its bytes, and is refused.
 */
export function textOnly(request: Json): boolean {
  if ('audio' in request) return false
  if (
    request.modalities !== undefined &&
    !(
      Array.isArray(request.modalities) &&
      request.modalities.every((modality) => modality === 'text')
    )
  ) {
    return false
  }
  if (!Array.isArray(request.messages)) return false

  return request.messages.every((message: unknown) => {
    if (!message || typeof message !== 'object' || 'audio' in message) return false
    const { content } = message as Json

    return (
      content === undefined ||
      content === null ||
      typeof content === 'string' ||
      (Array.isArray(content) &&
        content.every(
          (part: unknown) => !!part && typeof part === 'object' && (part as Json).type === 'text',
        ))
    )
  })
}

const positiveInt = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined

/**
 * The payload for the gateway: our route, only the allowed fields, and an answer no longer than
 * the cap, sent as both `max_tokens` and `max_completion_tokens` so any compatible provider reads it.
 */
export function gatewayPayload(request: Json, route: MexericaAiRoute, maxOutput: number): Json {
  const asked = positiveInt(request.max_completion_tokens) ?? positiveInt(request.max_tokens)
  const length = Math.min(asked ?? maxOutput, maxOutput)
  const payload: Json = { model: route.route, max_tokens: length, max_completion_tokens: length }

  for (const key of FORWARDED) if (request[key] !== undefined) payload[key] = request[key]
  if (request.stream === true) {
    const options =
      request.stream_options && typeof request.stream_options === 'object'
        ? (request.stream_options as Json)
        : {}

    payload.stream_options = { ...options, include_usage: true }
  }

  return payload
}

/** Dollars for these tokens at the server's estimate. */
export function costOf(settings: AiGatewaySettings, input: number, output: number) {
  const price = settings.estimate

  return price ? (input * price.input + output * price.output) / 1_000_000 : 0
}

/**
 * The most one request can use: no more input tokens than the bytes the gateway receives, and no
 * more output than the payload's max_tokens.
 */
export function reservationFor(
  settings: AiGatewaySettings,
  userId: string,
  day: string,
  body: string,
  payload: Json,
): AiReservation {
  const inputTokens = Buffer.byteLength(body)
  const outputTokens = payload.max_tokens as number

  return {
    userId,
    day,
    inputTokens,
    outputTokens,
    tokens: inputTokens + outputTokens,
    usd: costOf(settings, inputTokens, outputTokens),
  }
}

const tokens = (usage: Json | undefined, key: string) => {
  const value = usage?.[key]

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * What a request used. Only a finished answer that said both what it read and what it wrote
 * measures it; anything less keeps the whole reservation as what it used.
 */
export function measured(usage: Json | undefined, status: number, reservation: AiReservation) {
  const promptTokens = tokens(usage, 'prompt_tokens')
  const completionTokens = tokens(usage, 'completion_tokens')

  if (
    status < 200 ||
    status >= 300 ||
    promptTokens === undefined ||
    completionTokens === undefined
  ) {
    return {
      usageKnown: false,
      promptTokens: reservation.inputTokens,
      completionTokens: reservation.outputTokens,
      totalTokens: reservation.tokens,
    }
  }

  return {
    usageKnown: true,
    promptTokens,
    completionTokens,
    totalTokens: Math.max(tokens(usage, 'total_tokens') ?? 0, promptTokens + completionTokens),
  }
}
