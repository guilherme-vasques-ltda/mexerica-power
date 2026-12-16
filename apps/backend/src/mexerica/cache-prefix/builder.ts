import {
  buildHistorySpillIndex,
  computeBlockCut,
  normalizeAlternation,
  resolvePolicy,
} from './block-window'
import { mergeVolatileState, renderDynamicState } from './dynamic-state'
import { composeStaticSystem, sha256Hex } from './system-hygiene'

import type { ChatMessage, StablePayloadInput, StablePayloadResult, UserChatMessage } from './types'

/**
 * Appends rendered dynamic turn state to the final user message without
 * mutating any input object or array; adds a trailing user message if needed.
 */
export function attachDynamicStateToLastUser(
  messages: readonly ChatMessage[],
  stateBlock: string,
): ChatMessage[] {
  if (!stateBlock) return [...messages]

  const last = messages.at(-1)

  if (last?.role === 'user') {
    const updated: UserChatMessage =
      typeof last.content === 'string'
        ? {
            ...last,
            content: last.content === '' ? stateBlock : `${last.content}\n\n${stateBlock}`,
          }
        : {
            ...last,
            content: [...last.content, { type: 'text', text: stateBlock }],
          }

    return [...messages.slice(0, -1), updated]
  }

  return [...messages, { role: 'user', content: stateBlock }]
}

/**
 * Builds an immutable-prefix Chat Completions message array: static system
 * prompt (plus epoch-frozen history spill index), block-truncated history,
 * strict role alternation, and sanitized dynamic state at the final user turn.
 */
export function buildStableChatMessages(input: StablePayloadInput): StablePayloadResult {
  const policy = resolvePolicy(input.policy)
  const hygiene = composeStaticSystem(input.staticSystemSegments)
  const systemPrefixFingerprint = sha256Hex(hygiene.staticSystem)
  const history = input.history.filter((msg) => msg.role !== 'system')
  const cutIndex = computeBlockCut(history, policy)
  const spilled = history.slice(0, cutIndex)
  const kept = history.slice(cutIndex)
  const spillIndex = buildHistorySpillIndex(spilled, policy)
  const systemContent = [hygiene.staticSystem, spillIndex].filter(Boolean).join('\n\n')
  const normalized = normalizeAlternation(kept, policy.strictRoleAlternation)

  const prefixMessages: ChatMessage[] = systemContent
    ? [{ role: 'system', content: systemContent }, ...normalized.messages]
    : [...normalized.messages]

  const prefixJson = JSON.stringify(prefixMessages)
  const prefixFingerprint = sha256Hex(prefixJson)
  const prefixBytes = Buffer.byteLength(prefixJson, 'utf8')

  const mergedState = mergeVolatileState(hygiene.extractedState, input.dynamicState)
  const dynamicBlock = renderDynamicState(mergedState, policy.maxDynamicStateBytes)
  const dynamicStateBytes = Buffer.byteLength(dynamicBlock, 'utf8')
  const messages = attachDynamicStateToLastUser(prefixMessages, dynamicBlock)
  const totalBytes = Buffer.byteLength(JSON.stringify(messages), 'utf8')

  return {
    messages,
    systemPrefixFingerprint,
    prefixFingerprint,
    prefixBytes,
    dynamicStateBytes,
    totalBytes,
    cutIndex,
    spilledCount: spilled.length,
    volatileBlocksMoved: hygiene.volatileBlocksMoved,
    coalescedMessages: normalized.coalescedMessages,
  }
}
