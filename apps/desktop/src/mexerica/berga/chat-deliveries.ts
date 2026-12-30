import { objectOf, payloadOf } from '../chat/tool-payload.ts'

import { parseDelivery } from './parse-delivery.ts'
import { isRaw, list } from './parse-raw.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { Part } from '../../components/agent/panel/parts.ts'

const DELEGATE_TOOL = /^(?:mcp__nuphos-tools__)?berga_delegate$/u

function confirmedRequest(part: Part, originSessionId: string): string | undefined {
  if (
    part.type !== 'tool' ||
    part.state !== 'output-available' ||
    part.parentToolUseId ||
    !DELEGATE_TOOL.test(part.toolName)
  )
    return undefined

  const result = objectOf(part.output)

  if (result?.isError === true) return undefined
  const value = payloadOf(result)

  if (
    !isRaw(value) ||
    value.originSessionId !== originSessionId ||
    typeof value.id !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(value.id) ||
    !list(value.steps).some((step) => parseDelivery(step.delivery))
  )
    return undefined

  return value.id
}

/** A card belongs to the assistant reply that first contains the request receipt. */
export function deliveryMessages(messages: readonly Message[], originSessionId: string) {
  const seen = new Set<string>()
  const cards = new Map<string, string[]>()

  for (const message of messages) {
    if (message.role !== 'assistant') continue
    const ids: string[] = []

    for (const part of message.parts) {
      const id = confirmedRequest(part, originSessionId)

      if (!id || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
    }
    if (ids.length) cards.set(message.id, ids)
  }

  return cards
}
