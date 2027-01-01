// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomUUID } from 'node:crypto'

import type { ModelCallUsage } from './responses-turn-usage.ts'

type ObservedCall = Omit<ModelCallUsage, 'pricingContext'> & {
  newInputTokens?: number
  cacheWrite5mTokens?: number
  cacheWrite1hTokens?: number
}
type Fields = Record<string, unknown>

const record = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

function sum(...values: (number | undefined)[]) {
  if (values.some((value) => value === undefined)) return

  return count(values.reduce<number>((total, value) => total + (value ?? 0), 0))
}

function reportedFields(value: unknown): Fields {
  return Object.fromEntries(Object.entries(record(value)).filter(([, field]) => field != null))
}

function cacheUsage(usage: Fields, newInputTokens: number | undefined) {
  const absent = newInputTokens === undefined ? undefined : 0
  const cacheReadTokens = count(usage.cache_read_input_tokens ?? absent)
  const writes = usage.cache_creation_input_tokens
  const detail = usage.cache_creation
  const split = record(detail)
  const knownSplit =
    detail == null ||
    (detail === split &&
      Object.keys(split).every(
        (key) => key === 'ephemeral_5m_input_tokens' || key === 'ephemeral_1h_input_tokens',
      ))
  const absentSplit = knownSplit && (writes ?? absent) === 0 ? 0 : undefined
  const cacheWrite5mTokens = count(split.ephemeral_5m_input_tokens ?? absentSplit)
  const cacheWrite1hTokens = count(split.ephemeral_1h_input_tokens ?? absentSplit)
  const cacheWriteTokens =
    writes == null ? sum(cacheWrite5mTokens, cacheWrite1hTokens) : count(writes)

  return { cacheReadTokens, cacheWriteTokens, cacheWrite5mTokens, cacheWrite1hTokens }
}

function standardText(body: Fields) {
  const tools = body.tools ?? []

  return (
    Array.isArray(tools) &&
    tools.every((tool: unknown) => {
      const { type, name, input_schema: schema } = record(tool)

      return (
        (type === undefined || type === 'custom') && typeof name === 'string' && Boolean(schema)
      )
    }) &&
    (body.inference_geo === undefined || body.inference_geo === 'global') &&
    (body.speed === undefined || body.speed === 'standard') &&
    body.mcp_servers === undefined &&
    body.fallback === undefined &&
    body.container === undefined
  )
}

function standardRate(body: Fields, usage: Fields) {
  const hosted = usage.server_tool_use
  const breakdown = record(hosted)
  const standard =
    usage.service_tier === 'standard' ||
    (usage.service_tier == null && body.service_tier === 'standard_only')

  return (
    standard &&
    (usage.inference_geo == null || usage.inference_geo === 'global') &&
    standardText(body) &&
    (hosted == null ||
      (hosted === breakdown && Object.values(breakdown).every((value) => value === 0)))
  )
}

function completion(reason: unknown): ObservedCall['outcome'] {
  if (reason === 'max_tokens' || reason === 'model_context_window_exceeded') return 'incomplete'
  if (
    typeof reason === 'string' &&
    ['end_turn', 'tool_use', 'stop_sequence', 'refusal'].includes(reason)
  )
    return 'completed'

  return 'failed'
}

export function anthropicCallUsage(
  body: Fields,
  report: (call: ObservedCall) => void,
  dispatchedAt: number,
  signal: AbortSignal,
) {
  const id = randomUUID()
  let usage: Fields = {}
  let model: string | undefined
  let reason: unknown
  let terminal = false
  let starts = 0
  let errored = false
  let outputTokens: number | undefined
  let settled = false

  const interrupt = () => finish(true)

  function finish(cancelled: boolean) {
    if (settled) return
    settled = true
    signal.removeEventListener('abort', interrupt)
    if (starts !== 1) return
    const newInputTokens = count(usage.input_tokens)
    const cache = cacheUsage(usage, newInputTokens)
    const inputTokens = sum(newInputTokens, cache.cacheReadTokens, cache.cacheWriteTokens)
    const totalTokens = sum(inputTokens, outputTokens)
    let outcome: ObservedCall['outcome'] = 'failed'

    if (!errored) {
      if (terminal) outcome = completion(reason)
      else if (cancelled) outcome = 'cancelled'
    }
    const priceAllowed =
      (outcome === 'completed' || outcome === 'incomplete') &&
      inputTokens !== undefined &&
      outputTokens !== undefined &&
      standardRate(body, usage)

    const receipt = {
      id,
      dispatchedAt,
      route: 'anthropic-messages',
      ...(model && { modelId: model }),
      outcome,
      newInputTokens,
      inputTokens,
      ...cache,
      outputTokens,
      totalTokens,
      ...(priceAllowed && { pricingContext: 'anthropic-standard-local-tools' as const }),
    }

    report(receipt)
  }

  function observe(data: unknown) {
    const event = record(data)
    const message = event.type === 'message_start' ? record(event.message) : event

    if (event.type === 'message_start' || event.type === 'message') {
      starts++
      model =
        typeof message.model === 'string' && /^claude-[A-Za-z0-9._-]{1,120}$/u.test(message.model)
          ? message.model
          : undefined
      usage = record(message.usage)
      reason = message.stop_reason
      terminal = event.type === 'message'
      if (terminal) outputTokens = count(usage.output_tokens)
    } else if (event.type === 'message_delta' && starts === 1 && !terminal) {
      const delta = reportedFields(event.usage)
      const split = delta.cache_creation

      if (split === record(split))
        delta.cache_creation = { ...record(usage.cache_creation), ...reportedFields(split) }
      usage = { ...usage, ...delta }
      if ('output_tokens' in delta) outputTokens = count(delta.output_tokens)
      reason = record(event.delta).stop_reason ?? reason
    } else if (event.type === 'message_stop' && starts === 1) terminal = true
    else if (event.type === 'error') errored = true
  }

  signal.addEventListener('abort', interrupt, { once: true })

  return { observe, finish }
}
