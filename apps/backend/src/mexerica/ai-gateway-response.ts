/*
 * What a caller of IA do Mexerica may see of the gateway's answer: the fields Chat Completions
 * defines, each copied by name and only with the type the contract gives it, at every depth. A
 * diagnostic the provider nests anywhere (a choice, a message, a tool call, the log
 * probabilities, the usage) never passes, and the model is always the name the caller asked for.
 */

import { errorBody } from './ai-gateway-errors'

type Json = Record<string, unknown>
type Check = (value: unknown) => boolean

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText: Check = (value) => typeof value === 'string'
const isTextOrNull: Check = (value) => value === null || typeof value === 'string'
const isNumber: Check = (value) => typeof value === 'number' && Number.isFinite(value)
const isBytes: Check = (value) => Array.isArray(value) && value.every(Number.isInteger)

/** The fields whose value passes its check; nothing else. */
const keep = (from: Json, shape: Record<string, Check>): Json =>
  Object.fromEntries(
    Object.entries(shape).flatMap(([key, ok]) => (ok(from[key]) ? [[key, from[key]]] : [])),
  )

const objects = <T>(list: unknown, each: (item: Json) => T): T[] | undefined =>
  Array.isArray(list) ? list.filter(isObject).map(each) : undefined

const USAGE_COUNTS = {
  prompt_tokens: isNumber,
  completion_tokens: isNumber,
  total_tokens: isNumber,
}
const USAGE_DETAILS: Record<string, Record<string, Check>> = {
  prompt_tokens_details: { cached_tokens: isNumber, audio_tokens: isNumber },
  completion_tokens_details: {
    reasoning_tokens: isNumber,
    audio_tokens: isNumber,
    accepted_prediction_tokens: isNumber,
    rejected_prediction_tokens: isNumber,
  },
}

/** Token counts only: the known numbers of the usage and of its two details objects. */
export function usageNumbers(usage: unknown): Json | undefined {
  if (!isObject(usage)) return undefined
  const out = keep(usage, USAGE_COUNTS)

  for (const [key, shape] of Object.entries(USAGE_DETAILS)) {
    const details = usage[key]

    if (isObject(details)) out[key] = keep(details, shape)
  }

  return out
}

const TOKEN_LOGPROB = {
  token: isText,
  logprob: isNumber,
  bytes: (v: unknown) => v === null || isBytes(v),
}

function tokenLogprob(from: Json): Json {
  const out = keep(from, TOKEN_LOGPROB)
  const top = objects(from.top_logprobs, (item) => keep(item, TOKEN_LOGPROB))

  if (top) out.top_logprobs = top

  return out
}

function logprobs(from: unknown): Json | null | undefined {
  if (from === null) return null
  if (!isObject(from)) return undefined
  const out: Json = {}

  for (const key of ['content', 'refusal']) {
    if (from[key] === null) out[key] = null
    const list = objects(from[key], tokenLogprob)

    if (list) out[key] = list
  }

  return out
}

const functionCall = (call: Json) => keep(call, { name: isText, arguments: isText })

function toolCall(call: Json): Json {
  const out = keep(call, { index: isNumber, id: isText, type: isText })

  if (isObject(call.function)) out.function = functionCall(call.function)

  return out
}

const MESSAGE = {
  role: isText,
  content: isTextOrNull,
  refusal: isTextOrNull,
  reasoning_content: isTextOrNull,
  reasoning: isTextOrNull,
}

function message(from: unknown): Json | undefined {
  if (!isObject(from)) return undefined
  const out = keep(from, MESSAGE)
  const calls = objects(from.tool_calls, toolCall)

  if (calls) out.tool_calls = calls
  if (isObject(from.function_call)) out.function_call = functionCall(from.function_call)

  return out
}

function choice(from: Json): Json {
  const out = keep(from, { index: isNumber, finish_reason: isTextOrNull })
  const probabilities = logprobs(from.logprobs)
  const reply = message(from.message)
  const delta = message(from.delta)

  if (probabilities !== undefined) out.logprobs = probabilities
  if (reply) out.message = reply
  if (delta) out.delta = delta

  return out
}

/** The response, or one streamed chunk, as the caller may see it; null when it is not one. */
export function scrubCompletion(chunk: unknown, id: string, model: string): Json | null {
  if (!isObject(chunk) || chunk.error !== undefined || !Array.isArray(chunk.choices)) return null
  const out: Json = { id, ...keep(chunk, { object: isText, created: isNumber }), model }

  out.choices = objects(chunk.choices, choice)
  const usage = usageNumbers(chunk.usage)

  if (usage) out.usage = usage

  return out
}

export type SseEvent = { done: true } | { done: false; data: unknown } | { done: false; bad: true }

/**
 * Splits a text/event-stream into whole events: lines end in CRLF, LF or a lone CR, an event
 * ends at a blank line, and an event's data lines join with LF. Fields other than data are
 * dropped. `take` returns the events the text completes; `end` the one left without a blank line.
 */
export function sseParser() {
  let pending = ''
  let lastCr = false
  let data: string[] = []

  const finish = (): SseEvent[] => {
    if (data.length === 0) return []
    const text = data.join('\n')

    data = []
    if (text === '[DONE]') return [{ done: true }]
    try {
      return [{ done: false, data: JSON.parse(text) as unknown }]
    } catch {
      return [{ done: false, bad: true }]
    }
  }
  const line = (text: string): SseEvent[] => {
    if (text === '') return finish()
    if (text === 'data' || text.startsWith('data:')) {
      const value = text.slice(5)

      data.push(value.startsWith(' ') ? value.slice(1) : value)
    }

    return []
  }

  return {
    take(text: string): SseEvent[] {
      const events: SseEvent[] = []
      let input = text

      if (lastCr && input.startsWith('\n')) input = input.slice(1)
      lastCr = input.endsWith('\r')
      const lines = (pending + input).split(/\r\n|\r|\n/u)

      pending = lines.pop() ?? ''
      for (const each of lines) events.push(...line(each))

      return events
    },
    end(): SseEvent[] {
      const events = pending ? line(pending) : []

      pending = ''

      return [...events, ...finish()]
    },
  }
}

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store',
}
const STREAM_FAILED = 502

/** Relays sanitized SSE chunks from the gateway upstream and records final usage once. */
export function streamGatewayResponse(options: {
  upstream: Response
  id: string
  routeId: string
  record: (status: number, usage: Json | undefined) => Promise<void>
}): Response | null {
  const { upstream, id, routeId, record } = options
  const reader = upstream.body?.getReader()

  if (!reader) return null
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  const parser = sseParser()
  let finished = false
  let usage: Json | undefined

  const relay = (events: SseEvent[]) => {
    const out: string[] = []

    for (const event of events) {
      if (finished) break
      if (event.done) {
        out.push('data: [DONE]')
        finished = true
        continue
      }
      const chunk = 'data' in event ? scrubCompletion(event.data, id, routeId) : null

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
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read()
          const events = done
            ? [...parser.take(decoder.decode()), ...parser.end()]
            : parser.take(decoder.decode(value, { stream: true }))
          const { text, failed: bad } = relay(events)

          if (done && !bad && !finished)
            text.push(`data: ${JSON.stringify(errorBody('unavailable'))}`)
          if (text.length > 0) controller.enqueue(encoder.encode(`${text.join('\n\n')}\n\n`))
          if (bad || finished || done) {
            await record(bad || !finished ? STREAM_FAILED : upstream.status, usage)
            await reader.cancel().catch(() => {})
            controller.close()

            return
          }
          if (text.length > 0) return
        }
      } catch {
        await record(499, usage)
        controller.error(new Error('IA do Mexerica stream ended'))
      }
    },
    async cancel() {
      await reader.cancel().catch(() => {})
      await record(499, usage)
    },
  })

  return new Response(body, { headers: SSE_HEADERS })
}
