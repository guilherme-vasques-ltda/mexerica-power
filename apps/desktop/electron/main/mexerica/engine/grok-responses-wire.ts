import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'

import { oneOf, record } from '../../../../shared/mexerica/json-shape.ts'
import { validateToolSchema } from '../../../../shared/mexerica/model-profile/tool-schema.ts'
import { compatibleHeaders } from '../compatible-provider-bridge.ts'
import { checkedProviderResponse } from '../compatible-provider-response.ts'

import { nativeOutputGuard } from './native-output-guard.ts'
import { opaque } from './tool-exchange-contract.ts'

import type { NativeTool, ToolOutcome } from './tool-exchange-contract.ts'

export const GROK_RESPONSES_BASE = 'https://api.grok.com/v1'
export const GROK_RESPONSES_ROUTE = 'xai-responses'
const outcomes = ['completed', 'incomplete', 'cancelled', 'failed'] as const
const metric = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
const MAX_BODY = 16 * 1024 * 1024

export const failed = () => new Error('The AI could not complete this request.')

function counts(usage: Record<string, unknown> | null) {
  const input = record(usage?.input_tokens_details)

  return {
    inputTokens: metric(usage?.input_tokens),
    outputTokens: metric(usage?.output_tokens),
    totalTokens: metric(usage?.total_tokens),
    cacheReadTokens: metric(input?.cached_tokens),
    cacheWriteTokens: metric(input?.cache_write_tokens),
    reasoningTokens: metric(record(usage?.output_tokens_details)?.reasoning_tokens),
    costInUsdTicks: metric(usage?.cost_in_usd_ticks),
  }
}

export type GrokModelCallUsage = ReturnType<typeof counts> & {
  id: string
  route: typeof GROK_RESPONSES_ROUTE
  modelId?: string
  dispatchedAt: number
  outcome: (typeof outcomes)[number]
}

async function readResponse(
  response: Response,
  signal: AbortSignal,
  key: string,
  reflectsKey: (text: string) => boolean,
) {
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (!response.ok || !response.body || contentType !== 'application/json') {
    await response.body?.cancel()
    throw failed()
  }
  const source = Readable.fromWeb(response.body, { signal })
  let reply: Record<string, unknown> | null = null

  for await (const json of checkedProviderResponse(source, contentType, key)) {
    if (reflectsKey(json)) throw failed()
    reply = record(JSON.parse(json))
  }

  return reply
}

export async function postGrokResponse({
  send,
  now,
  signal,
  body,
  model,
  key,
  reflectsKey = nativeOutputGuard(key),
  report,
  cut,
}: {
  send: typeof fetch
  now: () => number
  signal: AbortSignal
  body: string
  model: string
  key: string
  reflectsKey?: (text: string) => boolean
  report: (call: GrokModelCallUsage) => void
  /** Set by a caller that keeps the text of a reply cut at the output limit; without it, one fails. */
  cut?: () => void
}) {
  if (Buffer.byteLength(body) > MAX_BODY) throw failed()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(300_000)])
  const id = randomUUID()
  const dispatchedAt = now()
  let terminal: GrokModelCallUsage['outcome'] | undefined
  let usage: Record<string, unknown> | null = null
  let modelId: string | undefined

  signal.throwIfAborted()
  try {
    const response = await send(`${GROK_RESPONSES_BASE}/responses`, {
      method: 'POST',
      headers: {
        ...compatibleHeaders('openai-responses', key),
        'content-type': 'application/json',
      },
      body,
      redirect: 'error',
      signal: deadline,
    })
    const reply = await readResponse(response, deadline, key, reflectsKey)

    if (
      typeof reply?.model === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(reply.model)
    )
      modelId = reply.model
    usage = record(reply?.usage)
    if (reply?.model !== model || !oneOf(reply.status, outcomes)) throw failed()
    terminal = reply.status
    if (reply.error) throw failed()
    if (
      terminal === 'incomplete' &&
      cut &&
      record(reply.incomplete_details)?.reason === 'max_output_tokens'
    )
      cut()
    else if (terminal !== 'completed') throw failed()
    deadline.throwIfAborted()

    return reply.output
  } catch {
    throw failed()
  } finally {
    report({
      id,
      route: GROK_RESPONSES_ROUTE,
      ...(modelId !== undefined && { modelId }),
      dispatchedAt,
      outcome: terminal ?? (signal.aborted ? 'cancelled' : 'failed'),
      ...counts(usage),
    })
  }
}

export function grokFunctions(tools: readonly NativeTool[]) {
  const names = new Set<string>()

  return tools.map(({ definition: { name, inputSchema } }) => {
    if (
      names.has(name) ||
      !/^[a-zA-Z0-9_-]{1,64}$/u.test(name) ||
      validateToolSchema(inputSchema, undefined, 'object') === 'invalid-schema'
    )
      throw failed()
    names.add(name)

    return { type: 'function', name, parameters: inputSchema }
  })
}

export function functionOutput({ key, ...result }: ToolOutcome) {
  let output: unknown

  if (result.outcome !== 'returned') output = JSON.stringify({ outcome: result.outcome })
  else output = result.output === 'text' ? result.value : JSON.stringify(result.value)

  return { type: 'function_call_output', call_id: key.callId, output }
}

function reasoningItem(item: Record<string, unknown>) {
  const { encrypted_content, summary } = item

  if (!(typeof encrypted_content === 'string' && encrypted_content) || !Array.isArray(summary))
    throw failed()

  return {
    encrypted_content,
    summary: summary.map((entry: unknown) => {
      const part = record(entry)

      if (part?.type !== 'summary_text' || typeof part.text !== 'string') throw failed()

      return { type: part.type, text: part.text }
    }),
  }
}

function assistantParts(content: unknown[], text: string[]) {
  return content.map((value) => {
    const part = record(value)

    if (part?.type === 'output_text' && typeof part.text === 'string') {
      text.push(part.text)

      return { type: part.type, text: part.text, annotations: [] }
    }
    if (part?.type === 'refusal' && typeof part.refusal === 'string') {
      text.push(part.refusal)

      return { type: part.type, refusal: part.refusal }
    }
    throw failed()
  })
}

/** `cut`: the reply stopped at its output limit, so its last item may be partial and no tool runs. */
export function grokOutput(output: unknown, cut = false) {
  if (!Array.isArray(output)) throw failed()
  const input: Record<string, unknown>[] = []
  const calls: { id: string; name: string; args: unknown }[] = []
  const text: string[] = []

  for (const value of output) {
    const item = record(value)

    if (!item) throw failed()
    const { type, id, status } = item

    if (id !== undefined && !opaque(id)) throw failed()
    if (status !== undefined && status !== 'completed' && !(cut && status === 'incomplete'))
      throw failed()
    const identity = id === undefined ? {} : { id }

    if (type === 'function_call') {
      const { call_id, name, arguments: serialized } = item

      if (!opaque(call_id) || typeof name !== 'string' || typeof serialized !== 'string')
        throw failed()
      try {
        calls.push({ id: call_id, name, args: JSON.parse(serialized) })
      } catch {
        throw failed()
      }
      input.push({ type, ...identity, call_id, name, arguments: serialized })
    } else if (type === 'reasoning') {
      input.push({ type, ...identity, ...reasoningItem(item) })
    } else if (type === 'message' && item.role === 'assistant' && Array.isArray(item.content)) {
      const content = assistantParts(item.content, text)

      input.push({ type, ...identity, role: 'assistant', content })
    } else {
      throw failed()
    }
  }
  if (cut ? calls.length : !calls.length && !text.some(Boolean)) throw failed()

  return { input, calls, text }
}
