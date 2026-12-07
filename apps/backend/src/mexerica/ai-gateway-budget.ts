import type { AiGatewaySettings, AiGatewayStore, AiReservation } from './ai-gateway'
import type { MexericaAiRoute } from '@/config/mexerica-ai-gateway'

/*
 * What IA do Mexerica may spend on one request, reserved before it is sent: the UTC day it counts
 * on, the payload the gateway gets (with the answer's length held to the server's cap) and the
 * most it can cost. A request whose real usage never arrives keeps that most.
 */

type Json = Record<string, unknown>

/** Fields a client could use to name someone else, change what the gateway keeps, or ask for more answers. */
const CLIENT_ONLY = ['user', 'safety_identifier', 'metadata', 'store', 'n', 'max_completion_tokens']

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

const positiveInt = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined

/** The payload for the gateway: our route, no client-only fields, and an answer no longer than the cap. */
export function gatewayPayload(request: Json, route: MexericaAiRoute, maxOutput: number): Json {
  const asked = positiveInt(request.max_completion_tokens) ?? positiveInt(request.max_tokens)
  const payload: Json = {
    ...request,
    model: route.route,
    max_tokens: Math.min(asked ?? maxOutput, maxOutput),
  }

  for (const key of CLIENT_ONLY) delete payload[key]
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
