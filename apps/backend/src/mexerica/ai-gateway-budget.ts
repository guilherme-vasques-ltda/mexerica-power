import { signedToolCalls } from './ai-gateway-google'
import { carriedImages, imagePart } from './ai-gateway-images'

import type { AiGatewaySettings, AiGatewayStore, AiReservation } from './ai-gateway'
import type { MexericaAiRoute } from '@/config/mexerica-ai-gateway'

/* What IA do Mexerica may spend on one request, reserved before it is sent: the UTC day it counts
 * on, the payload the gateway gets (with the answer's length held to the server's cap) and the
 * most it can cost. A request whose real usage never arrives keeps that most. */

type Json = Record<string, unknown>

/* The only request fields the gateway gets: anything else a client sends is dropped, not forwarded.
 * `tools`, `tool_choice` and `parallel_tool_calls` are handled by `gatewayPayload` itself, which
 * rebuilds the client-executed ones and only passes a hosted tool through where the server allows it. */
const FORWARDED = [
  'messages',
  'stream',
  'temperature',
  'top_p',
  'stop',
  'presence_penalty',
  'frequency_penalty',
  'seed',
  'response_format',
  'reasoning_effort',
]

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What a request's tools are: only functions the caller runs, tools the provider runs, or malformed. */
export type ToolKind = 'client' | 'hosted' | 'invalid'

const FUNCTION_TOOL_KEYS = new Set(['name', 'description', 'parameters', 'strict'])

/** A tool definition the caller executes itself: a named function and nothing else. */
function clientTool(tool: Json): boolean {
  if (Object.keys(tool).some((key) => key !== 'type' && key !== 'function')) return false
  const fn = tool.function

  if (!isObject(fn) || Object.keys(fn).some((key) => !FUNCTION_TOOL_KEYS.has(key))) return false
  if (typeof fn.name !== 'string' || fn.name === '') return false
  if (fn.description !== undefined && typeof fn.description !== 'string') return false
  if (fn.strict !== undefined && typeof fn.strict !== 'boolean') return false
  if (fn.parameters !== undefined && !isObject(fn.parameters)) return false

  return true
}

/** The same tool reduced to the fields a client-executed function may carry. */
function cleanTool(tool: Json): Json {
  const fn = tool.function as Json
  const clean: Json = { name: fn.name }

  if (fn.description !== undefined) clean.description = fn.description
  if (fn.parameters !== undefined) clean.parameters = fn.parameters
  if (fn.strict !== undefined) clean.strict = fn.strict

  return { type: 'function', function: clean }
}

/* Classifies a request's tools. A tool or tool choice with no `type`, or a type that is not a
 * string, names no format the server can bound, so it is malformed, never hosted. Any other
 * tool that is not a caller-executed function is one the provider runs inside the request —
 * search, code, files — and can spend beyond the tokens the request's own bytes and length cap
 * describe, so it is `hosted`, never counted as client tools. */
export function toolKind(request: Json): ToolKind {
  const { tools, tool_choice: choice, parallel_tool_calls: parallel } = request

  if (parallel !== undefined && typeof parallel !== 'boolean') return 'invalid'
  let hosted = false

  if (tools !== undefined) {
    if (!Array.isArray(tools)) return 'invalid'
    for (const tool of tools) {
      if (!isObject(tool) || typeof tool.type !== 'string' || tool.type === '') return 'invalid'
      if (tool.type !== 'function') {
        hosted = true
        continue
      }
      if (!clientTool(tool)) return 'invalid'
    }
  }

  const noTools = !Array.isArray(tools) || tools.length === 0
  const badString =
    typeof choice === 'string' &&
    (!['none', 'auto', 'required'].includes(choice) ||
      (!hosted && choice === 'required' && noTools))

  if (badString) return 'invalid'
  if (choice === undefined || typeof choice === 'string') return hosted ? 'hosted' : 'client'
  if (!isObject(choice) || typeof choice.type !== 'string' || choice.type === '') return 'invalid'
  if (choice.type !== 'function') return 'hosted'

  const fn = choice.function
  const badFunction =
    Object.keys(choice).some((key) => key !== 'type' && key !== 'function') ||
    !isObject(fn) ||
    Object.keys(fn).some((key) => key !== 'name') ||
    typeof fn.name !== 'string' ||
    fn.name === '' ||
    (!hosted && noTools)

  return badFunction ? 'invalid' : hosted ? 'hosted' : 'client'
}

/* The `tool_choice` as the gateway gets it, for client-executed functions only: 'none' is kept
 * only beside the tools the caller declined, never alone, which providers reject. */
function cleanToolChoice(choice: unknown, hasTools: boolean): unknown {
  if (typeof choice === 'string') return choice === 'none' && !hasTools ? undefined : choice
  if (isObject(choice))
    return { type: 'function', function: { name: (choice.function as Json).name } }

  return undefined
}

export const utcDay = (now: Date) => now.toISOString().slice(0, 10)

/**
 * Whether this deployment may carry hosted tools: only with both worst cases held — a positive,
 * finite USD amount per hosted tool, reserved in USD, and a positive token count, reserved
 * against the per-person cap. Either missing or zero lets a hosted tool past one of the two caps.
 */
export function canHostTools(settings: AiGatewaySettings): boolean {
  return (
    settings.hostedTools &&
    Number.isFinite(settings.hostedToolWorstCaseUsd) &&
    settings.hostedToolWorstCaseUsd > 0 &&
    settings.hostedToolWorstCaseTokens > 0
  )
}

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
 * Whether what the request carries can be bounded before it is sent: text by its bytes and, on a
 * route that takes them, the person's own images by the most each may use. Audio, a file or an
 * address could cost more, and is refused.
 */
export function boundedInput(request: Json, images = false): boolean {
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
          (part: unknown) =>
            isObject(part) &&
            (part.type === 'text' || (images && imagePart(message as Json, part))),
        ))
    )
  })
}

const positiveInt = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined

/* The payload for the gateway: our route, only the allowed fields, and an answer no longer than
 * the cap, as `max_tokens`, the limit the route's compatible providers read. Client-executed
 * tools are rebuilt from their allowed fields; a hosted tool is passed through only where the
 * server allows it for this route, and then only as the caller sent it — the reservation is
 * what bounds it, not this rebuild. */
export function gatewayPayload(
  request: Json,
  route: MexericaAiRoute,
  maxOutput: number,
  hostedTools: boolean,
  effort?: string,
): Json {
  const asked = positiveInt(request.max_completion_tokens) ?? positiveInt(request.max_tokens)
  const length = Math.min(asked ?? maxOutput, maxOutput)
  const payload: Json = { model: route.route, max_tokens: length }

  for (const key of FORWARDED) if (request[key] !== undefined) payload[key] = request[key]
  payload.messages = signedToolCalls(route.route, request.messages)
  if (effort && effort !== 'default') {
    if (route.route.startsWith('openrouter/')) payload.reasoning = { effort }
    else payload.reasoning_effort = effort
  }

  const kind = toolKind(request)

  if (kind === 'hosted' && hostedTools) {
    if (request.tools !== undefined) payload.tools = request.tools
    if (request.tool_choice !== undefined) payload.tool_choice = request.tool_choice
    if (request.parallel_tool_calls !== undefined) {
      payload.parallel_tool_calls = request.parallel_tool_calls
    }
  } else if (kind === 'client') {
    const hasTools = Array.isArray(request.tools) && request.tools.length > 0

    if (hasTools) payload.tools = (request.tools as Json[]).map(cleanTool)
    const choice = cleanToolChoice(request.tool_choice, hasTools)

    if (choice !== undefined) payload.tool_choice = choice
    if (request.parallel_tool_calls !== undefined) {
      payload.parallel_tool_calls = request.parallel_tool_calls
    }
  }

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

/* How many hosted tools a request carries: each the provider runs, so each needs its own worst
 * case held. A non-function tool_choice names one more the request asks the provider to run. */
const hostedCount = (payload: Json): number => {
  const tools = Array.isArray(payload.tools) ? payload.tools : []
  const carried = tools.filter((tool) => isObject(tool) && tool.type !== 'function').length
  const choiceHosted =
    isObject(payload.tool_choice) && payload.tool_choice.type !== 'function' ? 1 : 0

  return Math.max(carried, choiceHosted)
}

/* The most one request can use: no more input tokens than the bytes the gateway receives, with each
 * image at the most one may use instead of its bytes, and no more output than max_tokens. Each
 * hosted tool adds its worst case on top — in tokens for the per-person cap and in USD, its own
 * configured amount, for the daily USD cap — so the reserve bounds the whole request before
 * anything is sent, whatever the token price. */
export function reservationFor(
  settings: AiGatewaySettings,
  userId: string,
  day: string,
  body: string,
  payload: Json,
  hosted = false,
): AiReservation {
  const images = carriedImages(payload)
  const inputTokens = Buffer.byteLength(body) - images.bytes + images.count * settings.imageTokens
  const outputTokens = payload.max_tokens as number
  const tools = hosted ? hostedCount(payload) : 0
  const toolTokens = settings.hostedToolWorstCaseTokens * tools
  const toolUsd = settings.hostedToolWorstCaseUsd * tools

  return {
    userId,
    day,
    inputTokens,
    outputTokens,
    tokens: inputTokens + outputTokens + toolTokens,
    usd: costOf(settings, inputTokens, outputTokens) + toolUsd,
  }
}

const tokens = (usage: Json | undefined, key: string) => {
  const value = usage?.[key]

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/* What a request used. Only a finished answer that said both what it read and what it wrote
 * measures it; anything less keeps the whole reservation as what it used. A hosted tool's work
 * is beyond what the answer reports, so a request that carried one settles at its reservation —
 * the worst case it held — even when the answer reports its own tokens: releasing it to the
 * reported numbers would let a hosted cost the provider never itemized in that usage pass free. */
export function measured(
  usage: Json | undefined,
  status: number,
  reservation: AiReservation,
  hosted = false,
) {
  const keepReservation = () => ({
    usageKnown: false,
    promptTokens: reservation.inputTokens,
    completionTokens: reservation.outputTokens,
    totalTokens: reservation.tokens,
  })

  if (hosted) return keepReservation()

  const promptTokens = tokens(usage, 'prompt_tokens')
  const completionTokens = tokens(usage, 'completion_tokens')

  if (
    status < 200 ||
    status >= 300 ||
    promptTokens === undefined ||
    completionTokens === undefined
  ) {
    return keepReservation()
  }

  return {
    usageKnown: true,
    promptTokens,
    completionTokens,
    totalTokens: Math.max(tokens(usage, 'total_tokens') ?? 0, promptTokens + completionTokens),
  }
}
