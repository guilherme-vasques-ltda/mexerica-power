import { attachDynamicStateToLastUser } from './builder'
import { mergeVolatileState, renderDynamicState } from './dynamic-state'
import { MAX_VOLATILE_BLOCKS, shortHash, stripVolatileSystemBlocks } from './system-hygiene'

import type {
  ChatMessage,
  GatewayPrefixReason,
  GatewayPrefixStats,
  VolatileStateInput,
} from './types'

const MAX_MESSAGES = 8_192
const MAX_CALLS = 2_048
const MAX_SYSTEM_BYTES = 512 * 1024
const ALLOWED_ROLES = new Set(['system', 'developer', 'user', 'assistant', 'tool'])

type Json = Readonly<Record<string, unknown>>
type Policy = Readonly<{ enabled: boolean; hosted: boolean }>

const DISABLED_STATS: GatewayPrefixStats = {
  enabled: false,
  changed: false,
  reason: 'disabled',
  system_hash: '',
  prefix_hash: '',
  prefix_bytes: 0,
  dynamic_state_bytes: 0,
  volatile_blocks_moved: 0,
  coalesced_messages: 0,
}

const HOSTED_STATS: GatewayPrefixStats = {
  ...DISABLED_STATS,
  reason: 'hosted',
}

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isUnknownArray = (value: unknown): value is readonly unknown[] => Array.isArray(value)

const nonemptyText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function hasValidTextContent(content: unknown): boolean {
  if (content === undefined || content === null || typeof content === 'string') return true
  if (!isUnknownArray(content)) return false

  return content.every(
    (part) => isObject(part) && part.type === 'text' && typeof part.text === 'string',
  )
}

function collectPendingCalls(
  calls: readonly unknown[],
  seenIds: Set<string>,
): Map<string, string> | undefined {
  const pending = new Map<string, string>()

  for (const call of calls) {
    if (!isObject(call) || call.type !== 'function' || 'custom' in call) return undefined
    const { id, function: fn } = call

    if (!nonemptyText(id) || seenIds.has(id) || !isObject(fn)) return undefined
    if (!nonemptyText(fn.name) || typeof fn.arguments !== 'string') return undefined
    seenIds.add(id)
    pending.set(id, fn.name)
  }

  return pending
}

function verifyToolResults(
  messages: readonly unknown[],
  start: number,
  pending: Map<string, string>,
): number | undefined {
  const count = pending.size

  for (let offset = 0; offset < count; offset++) {
    const message = messages[start + offset]

    if (!isObject(message) || message.role !== 'tool' || 'audio' in message) return undefined
    if ('tool_calls' in message || 'function_call' in message) return undefined
    if (!hasValidTextContent(message.content)) return undefined
    const id = message.tool_call_id

    if (!nonemptyText(id)) return undefined
    const name = pending.get(id)

    if (name === undefined || ('name' in message && message.name !== name)) return undefined
    pending.delete(id)
  }

  return count
}

function isValidMessageHeader(msg: unknown): msg is Json {
  if (!isObject(msg) || typeof msg.role !== 'string' || !ALLOWED_ROLES.has(msg.role)) {
    return false
  }
  if ('audio' in msg || 'function_call' in msg || 'tool_call_id' in msg) {
    return false
  }

  return hasValidTextContent(msg.content) && msg.role !== 'tool'
}

function validateGatewayMessages(
  messages: readonly unknown[],
): 'ok' | 'ambiguous_history' | 'analysis_limit' {
  if (messages.length > MAX_MESSAGES) return 'analysis_limit'
  const seenIds = new Set<string>()

  for (let index = 0; index < messages.length; index++) {
    const msg = messages[index]

    if (!isValidMessageHeader(msg)) return 'ambiguous_history'
    if (msg.tool_calls === undefined) continue
    const calls = msg.tool_calls

    if (msg.role !== 'assistant' || !isUnknownArray(calls) || calls.length === 0) {
      return 'ambiguous_history'
    }
    if (seenIds.size + calls.length > MAX_CALLS) return 'analysis_limit'
    const pending = collectPendingCalls(calls, seenIds)
    const stepCount = pending ? verifyToolResults(messages, index + 1, pending) : undefined

    if (stepCount === undefined) return 'ambiguous_history'
    index += stepCount
  }

  return 'ok'
}

function systemTextOf(message: Json | undefined): string {
  if (message?.role !== 'system') return ''
  if (typeof message.content === 'string') return message.content
  if (!isUnknownArray(message.content)) return ''

  return message.content
    .map((part) => (isObject(part) && typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n')
}

type StrippedSystem = {
  updated: Json | null
  staticText: string
  dynamicBlock: string
  moved: number
}

function stripSystemArrayParts(parts: readonly unknown[]): StrippedSystem {
  let mergedState: VolatileStateInput = {}
  let moved = 0
  const nextParts: Json[] = []
  const staticTexts: string[] = []

  for (const part of parts) {
    if (!isObject(part) || part.type !== 'text' || typeof part.text !== 'string') continue
    if (moved >= MAX_VOLATILE_BLOCKS) {
      nextParts.push(part)
      if (part.text) staticTexts.push(part.text)
      continue
    }
    const hygiene = stripVolatileSystemBlocks(part.text)

    moved += hygiene.volatileBlocksMoved
    mergedState = mergeVolatileState(mergedState, hygiene.extractedState) ?? {}
    if (hygiene.staticSystem !== '') {
      nextParts.push({ ...part, text: hygiene.staticSystem })
      staticTexts.push(hygiene.staticSystem)
    }
  }

  const staticText = staticTexts.join('\n\n')

  return {
    updated: nextParts.length > 0 ? { role: 'system', content: nextParts } : null,
    staticText,
    dynamicBlock: renderDynamicState(mergedState),
    moved,
  }
}

function stripSystemMessage(message: Json): StrippedSystem {
  if (typeof message.content === 'string') {
    const hygiene = stripVolatileSystemBlocks(message.content)
    const dynamicBlock = renderDynamicState(hygiene.extractedState)

    return {
      updated: hygiene.staticSystem !== '' ? { ...message, content: hygiene.staticSystem } : null,
      staticText: hygiene.staticSystem,
      dynamicBlock,
      moved: hygiene.volatileBlocksMoved,
    }
  }

  const parts = isUnknownArray(message.content) ? message.content : []
  const result = stripSystemArrayParts(parts)

  return {
    ...result,
    updated: result.updated ? { ...message, content: result.updated.content } : null,
  }
}

function unchangedStats(
  reason: GatewayPrefixReason,
  systemText: string,
  messages: unknown,
): GatewayPrefixStats {
  const serialized = isUnknownArray(messages) ? JSON.stringify(messages) : '[]'

  return {
    enabled: true,
    changed: false,
    reason,
    system_hash: shortHash(systemText),
    prefix_hash: shortHash(serialized),
    prefix_bytes: Buffer.byteLength(serialized, 'utf8'),
    dynamic_state_bytes: 0,
    volatile_blocks_moved: 0,
    coalesced_messages: 0,
  }
}

/**
 * Stabilizes an outbound Chat Completions payload for KV-cache reuse by moving
 * known volatile blocks from the system prompt to the final user turn.
 * Fail-open: returns the exact input reference when disabled, hosted, or invalid.
 */
export function stabilizeGatewayPayload<T extends Json>(
  payload: T,
  policy: Policy,
): { payload: T; stats: GatewayPrefixStats } {
  if (!policy.enabled) return { payload, stats: DISABLED_STATS }
  if (policy.hosted) return { payload, stats: HOSTED_STATS }

  const messages = payload.messages

  if (!isUnknownArray(messages)) {
    return { payload, stats: unchangedStats('ambiguous_history', '', messages) }
  }

  const firstSystem = isObject(messages[0]) ? messages[0] : undefined
  const rawSystemText = systemTextOf(firstSystem)

  if (Buffer.byteLength(rawSystemText, 'utf8') > MAX_SYSTEM_BYTES) {
    return { payload, stats: unchangedStats('analysis_limit', '', messages) }
  }

  const validity = validateGatewayMessages(messages)

  if (validity !== 'ok') {
    return { payload, stats: unchangedStats(validity, rawSystemText, messages) }
  }
  if (firstSystem?.role !== 'system') {
    return { payload, stats: unchangedStats('unchanged', '', messages) }
  }

  const stripped = stripSystemMessage(firstSystem)

  if (stripped.moved === 0) {
    return { payload, stats: unchangedStats('unchanged', rawSystemText, messages) }
  }

  const prefixMessages = (
    stripped.updated ? [stripped.updated, ...messages.slice(1)] : messages.slice(1)
  ) as ChatMessage[]
  const prefixJson = JSON.stringify(prefixMessages)
  const nextMessages = attachDynamicStateToLastUser(prefixMessages, stripped.dynamicBlock)

  return {
    payload: { ...payload, messages: nextMessages },
    stats: {
      enabled: true,
      changed: true,
      reason: 'stabilized',
      system_hash: shortHash(stripped.staticText),
      prefix_hash: shortHash(prefixJson),
      prefix_bytes: Buffer.byteLength(prefixJson, 'utf8'),
      dynamic_state_bytes: Buffer.byteLength(stripped.dynamicBlock, 'utf8'),
      volatile_blocks_moved: stripped.moved,
      coalesced_messages: 0,
    },
  }
}
