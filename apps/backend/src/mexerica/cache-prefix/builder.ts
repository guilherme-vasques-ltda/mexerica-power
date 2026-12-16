import {
  buildHistorySpillIndex,
  computeBlockCut,
  normalizeAlternation,
  resolvePolicy,
} from './block-window'
import { mergeVolatileState, renderDynamicState } from './dynamic-state'
import { composeStaticSystem, sha256Hex } from './system-hygiene'

import type { ChatMessage, StablePayloadInput, StablePayloadResult, UserChatMessage } from './types'

function appendStateToUser(user: UserChatMessage, stateBlock: string): UserChatMessage {
  return typeof user.content === 'string'
    ? {
        ...user,
        content: user.content === '' ? stateBlock : `${user.content}\n\n${stateBlock}`,
      }
    : {
        ...user,
        content: [...user.content, { type: 'text', text: stateBlock }],
      }
}

/**
 * Appends rendered dynamic turn state to the final user message without
 * mutating any input object or array. Never appends a `user` turn after a
 * final tool-less `assistant` prefill; inserts before it or attaches to the
 * preceding `user` turn instead.
 */
export function attachDynamicStateToLastUser(
  messages: readonly ChatMessage[],
  stateBlock: string,
): ChatMessage[] {
  if (!stateBlock) return [...messages]

  const last = messages.at(-1)

  if (last?.role === 'user') {
    return [...messages.slice(0, -1), appendStateToUser(last, stateBlock)]
  }

  if (last?.role === 'assistant' && !last.tool_calls?.length) {
    const prev = messages.at(-2)

    if (prev?.role === 'user') {
      return [...messages.slice(0, -2), appendStateToUser(prev, stateBlock), last]
    }

    return [...messages.slice(0, -1), { role: 'user', content: stateBlock }, last]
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
