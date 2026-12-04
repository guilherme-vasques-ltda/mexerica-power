/*
 * What a caller of IA do Mexerica may see of the gateway's answer: the fields Chat Completions
 * defines, each copied by name, so a diagnostic the provider nests anywhere (a choice, a message,
 * a tool call, the usage) never passes, and the model is always the name the caller asked for.
 */

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const pick = (from: Json, keys: readonly string[]): Json =>
  Object.fromEntries(keys.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]))

const USAGE_COUNTS = ['prompt_tokens', 'completion_tokens', 'total_tokens']
const USAGE_DETAILS = new Set(['prompt_tokens_details', 'completion_tokens_details'])

/** Token counts only: every number in the usage and in its two details objects. */
export function usageNumbers(usage: unknown): Json | undefined {
  if (!isObject(usage)) return undefined
  const numbers = (from: Json) =>
    Object.fromEntries(
      Object.entries(from).filter(
        ([key, value]) =>
          !USAGE_DETAILS.has(key) && typeof value === 'number' && Number.isFinite(value),
      ),
    )
  const out: Json = numbers(pick(usage, USAGE_COUNTS))

  for (const key of USAGE_DETAILS) {
    const details = usage[key]

    if (isObject(details)) out[key] = numbers(details)
  }

  return out
}

function toolCall(call: unknown): Json | undefined {
  if (!isObject(call)) return undefined
  const out = pick(call, ['index', 'id', 'type'])

  if (isObject(call.function)) out.function = pick(call.function, ['name', 'arguments'])

  return out
}

function message(from: unknown): Json | undefined {
  if (!isObject(from)) return undefined
  const out = pick(from, ['role', 'content', 'refusal', 'reasoning_content', 'reasoning'])

  if (Array.isArray(from.tool_calls)) {
    out.tool_calls = from.tool_calls.map(toolCall).filter((call) => call !== undefined)
  }

  return out
}

function choice(from: unknown): Json | undefined {
  if (!isObject(from)) return undefined
  const out = pick(from, ['index', 'finish_reason', 'logprobs'])
  const reply = message(from.message)
  const delta = message(from.delta)

  if (reply) out.message = reply
  if (delta) out.delta = delta

  return out
}

/** The response, or one streamed chunk, as the caller may see it; null when it is not one. */
export function scrubCompletion(chunk: unknown, id: string, model: string): Json | null {
  if (!isObject(chunk) || chunk.error !== undefined || !Array.isArray(chunk.choices)) return null
  const out: Json = { id, object: chunk.object, created: chunk.created, model }

  out.choices = chunk.choices.map(choice).filter((c) => c !== undefined)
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
