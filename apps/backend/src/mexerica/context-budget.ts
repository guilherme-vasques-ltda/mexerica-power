import {
  COMPACTION_CONTEXT_TOKENS,
  CONTEXT_BYTES_PER_TOKEN,
  IMAGE_CONTEXT_TOKENS,
} from '../../../../packages/context-budget/src/weights.ts'

import { isObject, shortenToolResult } from './context-budget-content'
import { memoryReferences } from './memory-references'

export const L2_PRESSURE_BYTES = 96 * 1_024
const MAX_MESSAGES = 8_192
const MAX_CALLS = 2_048
const PROTECTED_STEPS = 2
const MIN_RESULT_GAIN = 1_024
const MIN_BATCH_GAIN = 16 * 1_024

type Json = Readonly<Record<string, unknown>>
type Policy = Readonly<{ enabled: boolean; hosted: boolean }>
type Mode = 'enabled' | 'disabled' | 'hosted'
type Reason =
  | 'below_threshold'
  | 'disabled'
  | 'hosted'
  | 'ambiguous_history'
  | 'analysis_limit'
  | 'protected'
  | 'no_batch'
  | 'byte_mismatch'
  | 'pruned'

export type ContextBudgetStats = {
  mode: Mode
  reason: Reason
  steps: number
  batches: number
  changed_results: number
  before_bytes: number
  after_bytes: number
  saved_bytes: number
}

type ToolResult = { index: number; name: string; message: Json }
type Step = ToolResult[]
type Proposal = { index: number; message: Json; content: unknown }

const ORDINARY_ROLES = new Set(['assistant', 'developer', 'system', 'user'])
const nonemptyText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function pendingCalls(calls: unknown[], ids: Set<string>): Map<string, string> | undefined {
  const pending = new Map<string, string>()

  for (const call of calls) {
    if (!isObject(call) || call.type !== 'function' || 'custom' in call) return
    const { id, function: fn } = call

    if (!nonemptyText(id) || ids.has(id) || !isObject(fn)) return
    if (!nonemptyText(fn.name) || typeof fn.arguments !== 'string') return
    ids.add(id)
    pending.set(id, fn.name)
  }

  return pending
}

type PairOutcome =
  { kind: 'complete'; step: Step } | { kind: 'stopped'; consumed: number } | { kind: 'invalid' }

function pairResults(
  messages: unknown[],
  start: number,
  pending: Map<string, string>,
): PairOutcome {
  const count = pending.size
  const results: Step = []

  for (let index = start; index < start + count; index++) {
    const message = messages[index]

    // End of conversation or a non-tool turn means this tool turn was stopped before completing.
    if (!isObject(message) || message.role !== 'tool') {
      return { kind: 'stopped', consumed: results.length }
    }
    if ('tool_calls' in message || 'function_call' in message) return { kind: 'invalid' }
    const id = message.tool_call_id

    if (!nonemptyText(id)) return { kind: 'invalid' }
    const name = pending.get(id)

    if (name === undefined || ('name' in message && message.name !== name)) {
      return { kind: 'invalid' }
    }
    pending.delete(id)
    results.push({ index, name, message })
  }

  return { kind: 'complete', step: results }
}

export function completeSteps(
  messages: unknown[],
): { steps: Step[] } | { reason: 'ambiguous_history' | 'analysis_limit' } {
  const steps: Step[] = []
  const ids = new Set<string>()

  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]

    if (
      !isObject(message) ||
      typeof message.role !== 'string' ||
      !ORDINARY_ROLES.has(message.role)
    ) {
      return { reason: 'ambiguous_history' }
    }
    if ('function_call' in message || 'tool_call_id' in message)
      return { reason: 'ambiguous_history' }
    if (!('tool_calls' in message)) continue
    const calls = message.tool_calls

    if (message.role !== 'assistant' || !Array.isArray(calls) || calls.length === 0) {
      return { reason: 'ambiguous_history' }
    }
    if (ids.size + calls.length > MAX_CALLS) return { reason: 'analysis_limit' }
    const pending = pendingCalls(calls, ids)

    if (!pending) return { reason: 'ambiguous_history' }
    const paired = pairResults(messages, index + 1, pending)

    if (paired.kind === 'invalid') return { reason: 'ambiguous_history' }
    if (paired.kind === 'stopped') {
      index += paired.consumed
      continue
    }
    steps.push(paired.step)
    index += paired.step.length
  }

  return { steps }
}

function acceptBatches(messages: unknown[], steps: Step[]) {
  let edited: unknown[] | undefined
  let pending: Proposal[] = []
  let batchGain = 0
  let gain = 0
  let changed = 0
  let batches = 0

  for (const step of steps.slice(0, -PROTECTED_STEPS)) {
    for (const { index, name, message } of step) {
      const proposal = shortenToolResult(message, name)

      if (!proposal) continue
      const { content } = proposal

      const saved =
        Buffer.byteLength(JSON.stringify(message.content)) -
        Buffer.byteLength(JSON.stringify(content))

      if (saved < MIN_RESULT_GAIN) continue
      pending.push({ index, message, content })
      batchGain += saved
    }
    // Close only at step boundaries so an appended suffix leaves earlier cuts stable.
    if (batchGain < MIN_BATCH_GAIN) continue
    edited ??= messages.slice()
    for (const { index, message, content } of pending) edited[index] = { ...message, content }
    changed += pending.length
    gain += batchGain
    batches++
    pending = []
    batchGain = 0
  }

  return { edited, gain, changed, batches }
}

function blockWeight(part: unknown): number {
  if (!isObject(part)) return 0
  if (
    part.type === 'image_url' &&
    isObject(part.image_url) &&
    typeof part.image_url.url === 'string'
  )
    return IMAGE_CONTEXT_TOKENS
  if (part.type === 'input_image' && typeof part.image_url === 'string') return IMAGE_CONTEXT_TOKENS
  if (part.type === 'compaction' && typeof part.encrypted_content === 'string')
    return COMPACTION_CONTEXT_TOKENS

  return 0
}

function pressureBytes(messages: unknown[], bodyBytes: number): number {
  let bytes = bodyBytes

  for (const message of messages) {
    if (!isObject(message) || !Array.isArray(message.content)) continue
    for (const part of message.content as unknown[]) {
      const weight = blockWeight(part)

      if (weight)
        bytes += weight * CONTEXT_BYTES_PER_TOKEN - Buffer.byteLength(JSON.stringify(part))
    }
  }

  return bytes
}

/** Prepares one outbound Chat Completions body from the gateway's filtered payload. */
export function prepareChatPayload<T extends Json>(payload: T, policy: Policy) {
  const body = JSON.stringify(payload)
  const size = Buffer.byteLength(body)
  let mode: Mode = policy.enabled ? 'enabled' : 'disabled'

  if (policy.hosted) mode = 'hosted'
  const unchanged = (reason: Reason, steps = 0) => ({
    payload,
    body,
    stats: {
      mode,
      reason,
      steps,
      batches: 0,
      changed_results: 0,
      before_bytes: size,
      after_bytes: size,
      saved_bytes: 0,
    } satisfies ContextBudgetStats,
  })

  if (mode !== 'enabled') return unchanged(mode)
  const messages = payload.messages

  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES) {
    if (size < L2_PRESSURE_BYTES) return unchanged('below_threshold')

    return unchanged(Array.isArray(messages) ? 'analysis_limit' : 'ambiguous_history')
  }
  const pressure = pressureBytes(messages, size) >= L2_PRESSURE_BYTES

  if (!pressure && !body.includes('memory_get')) return unchanged('below_threshold')
  const analysis = completeSteps(messages)

  if ('reason' in analysis) return unchanged(analysis.reason)
  const { steps } = analysis
  const cuts = pressure ? acceptBatches(messages, steps) : undefined
  const refs = memoryReferences(cuts?.edited ?? messages, steps)
  const edited = refs?.edited ?? cuts?.edited

  if (!edited) {
    if (!pressure) return unchanged('below_threshold')

    return unchanged(steps.length <= PROTECTED_STEPS ? 'protected' : 'no_batch', steps.length)
  }
  const gain = (cuts?.gain ?? 0) + (refs?.gain ?? 0)
  const changed = (cuts?.changed ?? 0) + (refs?.changed ?? 0)
  const batches = (cuts?.batches ?? 0) + (refs ? 1 : 0)
  const reduced = { ...payload, messages: edited }
  const reducedBody = JSON.stringify(reduced)
  const after = Buffer.byteLength(reducedBody)

  if (gain <= 0 || size - after !== gain) return unchanged('byte_mismatch', steps.length)

  return {
    payload: reduced,
    body: reducedBody,
    stats: {
      mode,
      reason: 'pruned',
      steps: steps.length,
      batches,
      changed_results: changed,
      before_bytes: size,
      after_bytes: after,
      saved_bytes: gain,
    } satisfies ContextBudgetStats,
  }
}
