import { attachDynamicStateToLastUser } from './builder'
import { DEFAULT_MAX_DYNAMIC_STATE_BYTES, renderDynamicStateDetailed } from './dynamic-state'
import { isObject, isUnknownArray, validateGatewayMessages } from './gateway-validate'
import {
  MAX_EXTRACTED_TURN_NOTES,
  MAX_VOLATILE_BLOCKS,
  mergeVolatileState,
  shortHash,
  stripVolatileSystemBlocks,
} from './system-hygiene'

import type { JsonRecord } from './gateway-validate'
import type {
  ChatMessage,
  GatewayPrefixReason,
  GatewayPrefixStats,
  VolatileStateInput,
} from './types'

const MAX_SYSTEM_BYTES = 512 * 1024
const WRAPPER_OVERHEAD_BYTES = Buffer.byteLength(
  '<mexerica_turn_state>\n</mexerica_turn_state>',
  'utf8',
)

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

function systemTextOf(message: JsonRecord | undefined): string {
  if (message?.role !== 'system') return ''
  if (typeof message.content === 'string') return message.content
  if (!isUnknownArray(message.content)) return ''

  return message.content
    .map((part) => (isObject(part) && typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n')
}

type StrippedSystem = {
  updated: JsonRecord | null
  staticText: string
  dynamicBlock: string
  moved: number
  overflowed: boolean
}

function rawExtractedBytesExceedCap(state: VolatileStateInput): boolean {
  const rawBlocks = state.rawTurnStateBlocks ?? []

  if (rawBlocks.length > MAX_EXTRACTED_TURN_NOTES) return true
  let total = WRAPPER_OVERHEAD_BYTES

  for (const block of rawBlocks) {
    total += Buffer.byteLength(block, 'utf8') + 1
    if (total > DEFAULT_MAX_DYNAMIC_STATE_BYTES) return true
  }

  return false
}

function finalizeExtractedState(
  state: VolatileStateInput,
  moved: number,
  overflowed: boolean,
): { dynamicBlock: string; overflowed: boolean } {
  if (overflowed || moved > MAX_VOLATILE_BLOCKS || rawExtractedBytesExceedCap(state)) {
    return { dynamicBlock: '', overflowed: true }
  }
  const rendered = renderDynamicStateDetailed(state, DEFAULT_MAX_DYNAMIC_STATE_BYTES)

  if (rendered.trimmed) return { dynamicBlock: '', overflowed: true }

  return { dynamicBlock: rendered.text, overflowed: false }
}

function carryDroppedCacheControl(nextParts: JsonRecord[], droppedCacheControl: unknown): void {
  if (droppedCacheControl === undefined || nextParts.length === 0) return
  const last = nextParts[nextParts.length - 1]

  if (last && !('cache_control' in last && last.cache_control !== undefined)) {
    nextParts[nextParts.length - 1] = { ...last, cache_control: droppedCacheControl }
  }
}

function stripSystemArrayParts(parts: readonly unknown[]): StrippedSystem {
  let mergedState: VolatileStateInput = {}
  let moved = 0
  let overflowed = false
  let droppedCacheControl: unknown
  const nextParts: JsonRecord[] = []
  const staticTexts: string[] = []

  for (const part of parts) {
    if (!isObject(part) || part.type !== 'text' || typeof part.text !== 'string') continue
    const hygiene = stripVolatileSystemBlocks(part.text, MAX_VOLATILE_BLOCKS - moved)

    moved += hygiene.volatileBlocksMoved
    if (hygiene.overflowed || moved > MAX_VOLATILE_BLOCKS) {
      overflowed = true
      break
    }
    mergedState = mergeVolatileState(mergedState, hygiene.extractedState) ?? {}
    if (hygiene.staticSystem !== '') {
      nextParts.push({ ...part, text: hygiene.staticSystem })
      staticTexts.push(hygiene.staticSystem)
    } else if ('cache_control' in part && part.cache_control !== undefined) {
      droppedCacheControl = part.cache_control
    }
  }

  carryDroppedCacheControl(nextParts, droppedCacheControl)
  const finalized = finalizeExtractedState(mergedState, moved, overflowed)

  return {
    updated: nextParts.length > 0 ? { role: 'system', content: nextParts } : null,
    staticText: staticTexts.join('\n\n'),
    dynamicBlock: finalized.dynamicBlock,
    moved,
    overflowed: finalized.overflowed,
  }
}

function stripSystemMessage(message: JsonRecord): StrippedSystem {
  if (typeof message.content === 'string') {
    const hygiene = stripVolatileSystemBlocks(message.content, MAX_VOLATILE_BLOCKS)
    const finalized = finalizeExtractedState(
      hygiene.extractedState,
      hygiene.volatileBlocksMoved,
      hygiene.overflowed,
    )

    return {
      updated: hygiene.staticSystem !== '' ? { ...message, content: hygiene.staticSystem } : null,
      staticText: hygiene.staticSystem,
      dynamicBlock: finalized.dynamicBlock,
      moved: hygiene.volatileBlocksMoved,
      overflowed: finalized.overflowed,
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
export function stabilizeGatewayPayload<T extends JsonRecord>(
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

  if (stripped.overflowed) {
    return { payload, stats: unchangedStats('analysis_limit', rawSystemText, messages) }
  }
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
