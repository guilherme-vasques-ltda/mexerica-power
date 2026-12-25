// Notices a turn calling the same tool with the same arguments over and over.
// It only observes: no model, no storage, and it never ends the turn. The person
// sees a warning next to Stop and decides.
import { createHash } from 'node:crypto'

export const REPEAT_THRESHOLDS: readonly number[] = [3, 6]
export const MAX_REPEAT_SIGNATURES = 256
const MAX_TRACKED_CALLS = MAX_REPEAT_SIGNATURES * 4

export type RepeatWarning = { toolCallId: string; count: number }

export type ObservedToolCall = {
  toolCallId: string
  title: string
  rawInput?: unknown
  status?: string
}

export type RepeatDetector = {
  observe: (call: ObservedToolCall) => RepeatWarning | null
  clear: () => void
  size: () => number
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const fields = Object.keys(value)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort((a, b) => (a < b ? -1 : 1))
      .map((key) => JSON.stringify(key) + ':' + stableJson((value as Record<string, unknown>)[key]))

    return `{${fields.join(',')}}`
  }

  return value === undefined ? 'null' : JSON.stringify(value)
}

export function hasRealArguments(value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.some(hasRealArguments)
  if (typeof value === 'object') return Object.values(value).some(hasRealArguments)

  return true
}

export function callSignature(tool: string, args: unknown): string | null {
  if (!tool || !hasRealArguments(args)) return null
  const digest = createHash('sha256').update(stableJson(args)).digest('hex').slice(0, 16)

  return `${tool}:${digest}`
}

export function dropOldest(entries: Set<string> | Map<string, unknown>): void {
  for (const key of entries.keys()) {
    entries.delete(key)

    return
  }
}

/** One per turn: drop it (or call `clear`) when the turn ends or is interrupted. */
export function createRepeatDetector(): RepeatDetector {
  const counts = new Map<string, number>()
  const counted = new Set<string>()

  return {
    observe: (call) => {
      // Streamed updates of one call share its id: only its first full input counts.
      if (counted.has(call.toolCallId)) return null
      const signature = callSignature(call.title, call.rawInput)

      if (!signature) return null
      counted.add(call.toolCallId)
      if (counted.size > MAX_TRACKED_CALLS) dropOldest(counted)
      const count = (counts.get(signature) ?? 0) + 1

      counts.delete(signature)
      counts.set(signature, count)
      if (counts.size > MAX_REPEAT_SIGNATURES) dropOldest(counts)

      return REPEAT_THRESHOLDS.includes(count) ? { toolCallId: call.toolCallId, count } : null
    },
    clear: () => {
      counts.clear()
      counted.clear()
    },
    size: () => counts.size,
  }
}
